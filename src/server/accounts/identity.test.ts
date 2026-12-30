import { describe, expect, test } from "bun:test";
import { ACCOUNT_HEADER } from "../../api/accountContract";
import { PLAYER_ID_HEADER } from "../../api/contract";
import type { D1Database } from "../d1";
import { gameDataFrom } from "../gameData";
import { json } from "../http";
import type { Route } from "../route";
import { api, DEC_20, PLAYER_HASH, PLAYER_ID, TEST_SITE, testEnv, testSource } from "../testApi";
import { createWorker, ROUTES } from "../worker";
import { previewDeployment } from "./deployment";
import { CLEARED_SESSION_COOKIE, endOtherSessions, isRecentLogin } from "./sessions";

const DAY = 24 * 60 * 60 * 1000;
const YEAR = 365 * DAY;

/** Routes that answer who the Worker takes the caller to be, one of each access and method. */
const PROBES: Route[] = (["GET", "POST", "PUT", "DELETE"] as const).flatMap((method): Route[] => [
  {
    method,
    path: /^\/api\/game$/,
    access: "game",
    handle: async ({ player }) => json({ player: player ?? null }),
  },
  {
    method,
    path: /^\/api\/open$/,
    access: "open",
    handle: async ({ player }) => json({ player: player ?? null }),
  },
  {
    method,
    path: /^\/api\/session$/,
    access: "session",
    handle: async ({ player, session }) =>
      json({ player, accountId: session.accountId, username: session.username }),
  },
]);

const probes = (routes = PROBES) => api(DEC_20, gameDataFrom(testSource()), routes);
type Server = ReturnType<typeof api>;

/** Marks PLAYER_ID as merged into the account. */
const claim = ({ sqlite }: Server, accountId: string) =>
  sqlite.run("INSERT INTO claimed_players VALUES (?, ?)", [PLAYER_HASH, accountId]);

const RESULT = { format: 1, kind: "daily", trip: 50, guesses: ["B", "C", "D", "E"], hints: 0 };
const RESULTS_BODY = JSON.stringify({ items: [RESULT] });

describe("who sent a request to the game's routes", () => {
  test("is nobody without a header, whatever the cookie", async () => {
    const server = probes();
    const { cookie } = await server.signIn();

    const response = await server.get("/api/game", { Cookie: cookie });

    expect(await response.json()).toEqual({ player: null });
  });

  test("is the player whose ID it carries", async () => {
    const response = await probes().get("/api/game", { [PLAYER_ID_HEADER]: PLAYER_ID });

    expect(await response.json()).toEqual({ player: { idHash: PLAYER_HASH } });
  });

  test("is refused as signed out for a player ID merged into an account", async () => {
    const server = probes();
    claim(server, (await server.signIn()).id);

    const response = await server.get("/api/game", { [PLAYER_ID_HEADER]: PLAYER_ID });

    expect(response.status).toBe(401);
  });

  test("is the account's player when the session is that account's", async () => {
    const server = probes();
    const ada = await server.signIn();

    const response = await server.get("/api/game", ada.gameHeaders);

    expect(await response.json()).toEqual({
      player: { idHash: ada.playerHash, accountId: ada.id },
    });
  });

  test("is refused as signed out for an account without its own live session", async () => {
    const server = probes();
    const ada = await server.signIn("Ada");
    const bo = await server.signIn("Bo");

    for (const headers of [
      { [ACCOUNT_HEADER]: ada.id },
      { [ACCOUNT_HEADER]: ada.id, Cookie: bo.cookie },
      { [ACCOUNT_HEADER]: ada.id, Cookie: `__Host-akle-session=${"x".repeat(43)}` },
      { [ACCOUNT_HEADER]: "", Cookie: ada.cookie },
    ] as Record<string, string>[]) {
      expect((await server.get("/api/game", headers)).status).toBe(401);
    }
  });

  test("is malformed with both a player ID and an account", async () => {
    const server = probes();
    const { gameHeaders } = await server.signIn();

    const response = await server.get("/api/game", {
      ...gameHeaders,
      [PLAYER_ID_HEADER]: PLAYER_ID,
    });

    expect(response.status).toBe(400);
  });

  test("needs no Origin, as another site can't send either header", async () => {
    const server = probes();
    const { gameHeaders } = await server.signIn();

    const response = await server.send("POST", "/api/game", { headers: gameHeaders });

    expect(response.status).toBe(200);
  });
});

/** The database, in which `change` lands right after the request's identity check. */
function changingAfterIdentityCheck({ d1 }: Server, change: () => void): D1Database {
  let checked = false;
  return {
    prepare: (query) => d1.prepare(query),
    async batch<Row>(statements: Parameters<D1Database["batch"]>[0]) {
      const results = await d1.batch<Row>(statements);
      if (!checked) change();
      checked = true;
      return results;
    },
  };
}

const sendResults = (server: Server, db: D1Database, headers: Record<string, string>) =>
  server.worker.fetch(
    new Request(`${TEST_SITE}/api/results`, { method: "POST", headers, body: RESULTS_BODY }),
    testEnv(db),
  );

describe("a result that raced", () => {
  test("its player's merge fails, and is signed out when sent again", async () => {
    const server = api();
    const ada = await server.signIn();
    const racing = changingAfterIdentityCheck(server, () => claim(server, ada.id));

    const response = await sendResults(server, racing, { [PLAYER_ID_HEADER]: PLAYER_ID });

    expect(response.status).toBe(500);
    expect(server.sqlite.query("SELECT * FROM daily_results").all()).toEqual([]);
    expect((await server.submit([RESULT])).status).toBe(401);
  });

  test("its account's deletion leaves nothing behind", async () => {
    const server = api();
    const ada = await server.signIn();
    const racing = changingAfterIdentityCheck(server, () => {
      server.sqlite.run("DELETE FROM players");
    });

    const response = await sendResults(server, racing, ada.gameHeaders);

    expect(response.status).toBe(500);
    expect(server.sqlite.query("SELECT * FROM players").all()).toEqual([]);
  });
});

describe("a signed-in account on the game's routes", () => {
  test("sends results as its own player", async () => {
    const server = api();
    const { gameHeaders } = await server.signIn();

    const response = await server.post("/api/results", RESULTS_BODY, gameHeaders);

    expect(await response.json()).toEqual({ answers: ["accepted"] });
    const board = await (await server.get("/api/boards/daily/50", gameHeaders)).json();
    expect(board).toMatchObject({ players: 1, own: { rank: 1, name: "Ada" }, nickname: "Ada" });
  });

  test.each([
    ["GET", "/api/player"],
    ["DELETE", "/api/player"],
    ["PUT", "/api/player/nickname"],
    ["DELETE", "/api/player/nickname"],
  ])("can't %s %s, which the account page does its own way", async (method, path) => {
    const server = api();
    const { gameHeaders: headers } = await server.signIn();

    expect((await server.send(method, path, { headers })).status).toBe(403);

    expect(server.sqlite.query("SELECT nickname FROM players").all()).toEqual([
      { nickname: "Ada" },
    ]);
  });
});

describe("the accounts' routes", () => {
  test("are never declared as the game's, which skip the origin check", () => {
    const misplaced = ROUTES.filter(
      ({ path, access }) =>
        /^\^\\\/api\\\/(login|passkeys|account|friends|invites)/.test(path.source) &&
        access === "game",
    );
    expect(misplaced).toEqual([]);
  });

  test("answer 401 without a live session", async () => {
    const server = probes();
    const { cookie } = await server.signIn();

    expect((await server.get("/api/session")).status).toBe(401);
    server.passTime(YEAR);
    expect((await server.get("/api/session", { Cookie: cookie })).status).toBe(401);
  });

  test("know the account by its cookie alone", async () => {
    const server = probes();
    const ada = await server.signIn();

    const response = await server.get("/api/session", { Cookie: `a=b; ${ada.cookie}; c=d` });

    expect(await response.json()).toEqual({
      player: { idHash: ada.playerHash, accountId: ada.id },
      accountId: ada.id,
      username: "Ada",
    });
  });

  test.each(["/api/open", "/api/session"])(
    "refuse everything but a GET from another origin or without one: %s",
    async (path) => {
      const server = probes();
      const { cookie, accountHeaders } = await server.signIn();

      expect((await server.get(path, { Cookie: cookie })).status).toBe(200);
      for (const method of ["POST", "PUT", "DELETE"]) {
        const status = async (headers: Record<string, string>) =>
          (await server.send(method, path, { headers })).status;
        expect(await status({ Cookie: cookie })).toBe(403);
        expect(await status({ Cookie: cookie, Origin: "https://evil.example" })).toBe(403);
        expect(await status({ Cookie: cookie, Origin: "null" })).toBe(403);
        expect(await status(accountHeaders)).toBe(200);
      }
    },
  );

  test("check the account header when it is sent: another account's tab is signed out", async () => {
    const server = probes();
    const ada = await server.signIn("Ada");
    const bo = await server.signIn("Bo");
    // The browser is now signed in as Bo.
    const status = async (headers: Record<string, string>) =>
      (await server.send("POST", "/api/session", { headers: { ...bo.accountHeaders, ...headers } }))
        .status;

    expect(await status({ [ACCOUNT_HEADER]: bo.id })).toBe(200);
    expect(await status({ [ACCOUNT_HEADER]: ada.id })).toBe(401);
    expect(await status({})).toBe(200);
  });

  test("can require the account header", async () => {
    const strict: Route = {
      method: "POST",
      path: /^\/api\/strict$/,
      access: "session",
      needsAccountHeader: true,
      handle: async ({ session }) => json({ accountId: session.accountId }),
    };
    const server = probes([strict]);
    const { id, accountHeaders } = await server.signIn();
    const other = await server.signIn("Bo");
    const status = async (headers: Record<string, string>) =>
      (await server.send("POST", "/api/strict", { headers: { ...accountHeaders, ...headers } }))
        .status;

    expect(await status({ [ACCOUNT_HEADER]: id })).toBe(200);
    expect(await status({ [ACCOUNT_HEADER]: other.id })).toBe(401);
    expect(await status({})).toBe(400);
  });

  test("require it wherever a device sends its own history or player", () => {
    const lax = ROUTES.filter(
      (route) =>
        ["/api/account/sync", "/api/account/device"].some((path) => route.path.test(path)) &&
        !(route.access === "session" && route.needsAccountHeader),
    );
    expect(lax).toEqual([]);
  });

  test("refuse one preview's page acting on another preview", async () => {
    const { d1 } = probes();
    const worker = createWorker({
      clock: () => DEC_20,
      gameData: gameDataFrom(testSource()),
      deployment: previewDeployment(),
      routes: PROBES,
    });
    const site = (pr: number) => `https://pr-${pr}-akle.someone.workers.dev`;
    const status = async (Origin: string) =>
      (
        await worker.fetch(
          new Request(`${site(1)}/api/open`, { method: "POST", headers: { Origin } }),
          testEnv(d1),
        )
      ).status;

    expect(await status(site(1))).toBe(200);
    expect(await status(site(2))).toBe(403);
  });

  test("answer 503 on a host the deployment doesn't know, where the game still works", async () => {
    const { worker, d1 } = probes();
    const status = async (path: string) =>
      (await worker.fetch(new Request(`https://elsewhere.example${path}`), testEnv(d1))).status;

    expect(await status("/api/open")).toBe(503);
    expect(await status("/api/session")).toBe(503);
    expect(await status("/api/game")).toBe(200);
  });

  test("before signing in, know the device's player but take a merged ID as nobody", async () => {
    const server = probes();
    const post = (id: string) =>
      server.send("POST", "/api/open", { headers: { Origin: TEST_SITE, [PLAYER_ID_HEADER]: id } });

    expect(await (await post(PLAYER_ID)).json()).toEqual({ player: { idHash: PLAYER_HASH } });
    claim(server, (await server.signIn()).id);
    const merged = await post(PLAYER_ID);
    expect(merged.status).toBe(200);
    expect(await merged.json()).toEqual({ player: null });
    expect((await post("x")).status).toBe(400);
  });
});

describe("a session", () => {
  const seen = ({ sqlite }: Server) =>
    sqlite.query<{ last_seen: string }, []>("SELECT last_seen FROM players").get()!.last_seen;

  test("is renewed for a year on its first use each UTC day, marking the player seen", async () => {
    const server = probes();
    const { cookie, gameHeaders } = await server.signIn();
    const setCookie = async (path: string, headers: Record<string, string>) =>
      (await server.get(path, headers)).headers.get("Set-Cookie");

    expect(await setCookie("/api/session", { Cookie: cookie })).toBeNull();
    server.passTime(DAY);
    expect(await setCookie("/api/game", gameHeaders)).toBe(
      `${cookie}; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=31536000`,
    );
    expect(await setCookie("/api/session", { Cookie: cookie })).toBeNull();
    expect(seen(server)).toBe("2026-12-21");

    server.passTime(YEAR - 1);
    expect(await setCookie("/api/session", { Cookie: cookie })).toStartWith(cookie);
  });

  test("isn't renewed by a request that names another account", async () => {
    const server = probes();
    const { cookie } = await server.signIn();
    server.passTime(DAY);

    await server.get("/api/game", { Cookie: cookie, [ACCOUNT_HEADER]: crypto.randomUUID() });

    expect(seen(server)).toBe("2026-12-20");
  });

  test("gives way to a cookie the answer sets itself", async () => {
    const signOut: Route = {
      method: "GET",
      path: /^\/api\/out$/,
      access: "session",
      handle: async () => json({}, 200, { "Set-Cookie": CLEARED_SESSION_COOKIE }),
    };
    const server = probes([signOut]);
    const { cookie } = await server.signIn();
    server.passTime(DAY);

    const response = await server.get("/api/out", { Cookie: cookie });

    expect(response.headers.getSetCookie()).toEqual([
      "__Host-akle-session=; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=0",
    ]);
  });

  test("is stored only as a hash", async () => {
    const { signIn, sqlite } = probes();
    const { cookie } = await signIn();

    const stored = JSON.stringify(sqlite.query("SELECT * FROM sessions").all());

    expect(stored).not.toContain(cookie.split("=")[1]!);
  });

  test("can sign out every other device of its own account", async () => {
    const signOutOthers: Route = {
      method: "DELETE",
      path: /^\/api\/others$/,
      access: "session",
      handle: async ({ db, session }) => {
        await endOtherSessions(db, session).run();
        return json({});
      },
    };
    const server = probes([...PROBES, signOutOthers]);
    const phone = await server.signIn("Ada");
    const laptop = await server.signIn("Ada");
    const bo = await server.signIn("Bo");

    await server.send("DELETE", "/api/others", { headers: phone.accountHeaders });

    const statuses = [];
    for (const { cookie } of [phone, laptop, bo]) {
      statuses.push((await server.get("/api/session", { Cookie: cookie })).status);
    }
    expect(statuses).toEqual([200, 401, 200]);
  });

  test("counts as a recent login for ten minutes", () => {
    const session = { tokenHash: "", accountId: "", username: "", authenticatedAt: DEC_20 };
    expect(isRecentLogin(session, DEC_20 + 10 * 60 * 1000 - 1)).toBe(true);
    expect(isRecentLogin(session, DEC_20 + 10 * 60 * 1000)).toBe(false);
  });
});

describe("the daily cron", () => {
  test("deletes login codes after two days, and logins and links that have run out", async () => {
    const { signIn, sqlite, worker, d1 } = api();
    const ada = await signIn("Ada");
    const bo = await signIn("Bo");
    const now = DEC_20 + 3 * DAY;
    const addCode = (hash: string, created: number) =>
      sqlite.run(
        `INSERT INTO login_codes (login_hash, email_hash, code_hash, created_at, expires_at)
         VALUES (?, 'e', 'c', ?, ?)`,
        [hash, created, created + 1],
      );
    addCode("old", now - 2 * DAY - 1);
    addCode("kept", now - 2 * DAY);
    sqlite.run("UPDATE sessions SET expires_at = ? WHERE account_id = ?", [now, ada.id]);
    sqlite.run("INSERT INTO passkey_challenges VALUES ('old', NULL, ?), ('kept', NULL, ?)", [
      now,
      now + 1,
    ]);
    sqlite.run("INSERT INTO friend_invites VALUES (?, 'old', ?), (?, 'kept', ?)", [
      ada.id,
      now,
      bo.id,
      now + 1,
    ]);

    await worker.scheduled({ scheduledTime: now }, testEnv(d1));

    const all = (sql: string) => sqlite.query(sql).values().flat();
    expect(all("SELECT login_hash FROM login_codes")).toEqual(["kept"]);
    expect(all("SELECT account_id FROM sessions")).toEqual([bo.id]);
    expect(all("SELECT challenge_hash FROM passkey_challenges")).toEqual(["kept"]);
    expect(all("SELECT token FROM friend_invites")).toEqual(["kept"]);
    expect(all("SELECT COUNT(*) FROM accounts")).toEqual([2]);
  });

  test("keeps an unused account for two years, though its login runs out after one", async () => {
    const { signIn, sqlite, worker, d1 } = api();
    await signIn();

    await worker.scheduled({ scheduledTime: Date.UTC(2028, 11, 20) }, testEnv(d1));

    expect(sqlite.query("SELECT username_key FROM accounts").all()).toHaveLength(1);
    expect(sqlite.query("SELECT last_seen FROM players").all()).toEqual([
      { last_seen: "2026-12-20" },
    ]);
    expect(sqlite.query("SELECT * FROM sessions").all()).toEqual([]);
  });

  test("then expires it with everything it has", async () => {
    const { signIn, sqlite, worker, d1 } = api();
    await signIn();

    await worker.scheduled({ scheduledTime: Date.UTC(2028, 11, 21) }, testEnv(d1));

    for (const table of ["players", "accounts", "sessions"]) {
      expect(sqlite.query(`SELECT * FROM ${table}`).all()).toEqual([]);
    }
  });
});
