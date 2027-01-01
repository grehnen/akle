import { describe, expect, test } from "bun:test";
import { ACCOUNT_HEADER } from "../../api/accountContract";
import { gameDataFrom } from "../gameData";
import {
  api,
  DEC_20,
  PLAYER_HASH,
  type SignedInDevice,
  TEST_SITE,
  testDeployment,
  testEnv,
  testSource,
} from "../testApi";
import { createWorker } from "../worker";

const MINUTE = 60 * 1000;
const DAY = 24 * 60 * MINUTE;
type Server = ReturnType<typeof api>;

const CLEARED = "__Host-akle-session=; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=0";
const RECEIVED = new Date(DEC_20).toISOString();
const DAILY = { format: 1, kind: "daily", trip: 50, guesses: ["B", "X1", "C", "D", "E"], hints: 1 };

const postLogin = ({ send }: Server, path: string, body: object) =>
  send("POST", path, { body: JSON.stringify(body), headers: { Origin: TEST_SITE } });

async function askForCode(server: Server, email: string) {
  const response = await postLogin(server, "/api/login/code", { email });
  const { loginId } = (await response.json()) as { loginId: string };
  return { loginId, code: server.mailbox.sent.at(-1)!.code };
}

const status = async ({ get }: Server, { cookie }: SignedInDevice) =>
  (await get("/api/account", { Cookie: cookie })).status;

const rename = ({ send }: Server, device: SignedInDevice, username: unknown) =>
  send("PUT", "/api/account/username", {
    headers: device.accountHeaders,
    body: JSON.stringify({ username }),
  });

type Login = Awaited<ReturnType<typeof askForCode>>;

const changeEmail = (
  { send }: Server,
  device: SignedInDevice,
  login: object,
  headers: Record<string, string> = {},
) =>
  send("PUT", "/api/account/email", {
    headers: { ...device.accountHeaders, ...headers },
    body: JSON.stringify(login),
  });

/** What logging in with an address leads to: its account's ID, or `sign-up`. */
async function loginBy(server: Server, email: string): Promise<string> {
  const response = await postLogin(server, "/api/login/verify", await askForCode(server, email));
  const answer = (await response.json()) as { kind: string; account?: { id: string } };
  return answer.account?.id ?? answer.kind;
}

const wrongCode = ({ loginId, code }: Login): Login => ({
  loginId,
  code: code === "00000000" ? "00000001" : "00000000",
});

const remove = ({ send }: Server, path: string, headers: Record<string, string>) =>
  send("DELETE", path, { headers });

describe("GET /api/account", () => {
  test("tells about the account, its passkeys and how many other devices are signed in", async () => {
    const server = api();
    const old = await server.signIn("Ada");
    server.sqlite.run("UPDATE sessions SET expires_at = ?", [DEC_20]);
    const phone = await server.signIn("Ada");
    await server.signIn("Ada");
    await server.signIn("Bo");
    server.sqlite.run(
      "INSERT INTO passkeys VALUES ('key-1', ?1, 'pub', 0, '[]', 1, 2), ('key-2', ?1, 'pub', 0, '[]', 3, NULL)",
      [phone.id],
    );

    const response = await server.get("/api/account", { Cookie: phone.cookie });

    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(await response.json()).toEqual({
      id: phone.id,
      username: "Ada",
      createdAt: DEC_20,
      passkeys: [
        { id: "key-1", createdAt: 1, lastUsedAt: 2 },
        { id: "key-2", createdAt: 3, lastUsedAt: null },
      ],
      otherSessions: 1,
      profile: { statistics: "friends", recentTrips: "friends" },
      acceptsFriendRequests: true,
    });
    expect(await status(server, old)).toBe(401);
  });
});

describe("every account route", () => {
  test("but signing out needs a session, and the one of the account named", async () => {
    const server = api();
    const ada = await server.signIn("Ada");
    const bo = await server.signIn("Bo");
    for (const [method, path] of [
      ["GET", "/api/account"],
      ["PUT", "/api/account/username"],
      ["PUT", "/api/account/email"],
      ["POST", "/api/account/profile"],
      ["PUT", "/api/account/profile/statistics"],
      ["PUT", "/api/account/friend-requests"],
      ["GET", "/api/account/export"],
      ["DELETE", "/api/account"],
      ["DELETE", "/api/account/sessions"],
    ] as const) {
      const signedOut = await server.send(method, path, { headers: { Origin: TEST_SITE } });
      const mismatched = await server.send(method, path, {
        headers: { ...ada.accountHeaders, [ACCOUNT_HEADER]: bo.id },
      });
      expect([path, signedOut.status, mismatched.status]).toEqual([path, 401, 401]);
    }
    expect([await status(server, ada), await status(server, bo)]).toEqual([200, 200]);
  });
});

test("another site can use none of the login and account routes", async () => {
  const server = api();
  const ada = await server.signIn("Ada");
  for (const [method, path] of [
    ["POST", "/api/login/code"],
    ["POST", "/api/login/verify"],
    ["POST", "/api/account"],
    ["PUT", "/api/account/username"],
    ["PUT", "/api/account/email"],
    ["PUT", "/api/account/friend-requests"],
    ["DELETE", "/api/account"],
    ["DELETE", "/api/account/session"],
    ["DELETE", "/api/account/sessions"],
  ] as const) {
    for (const origin of [{}, { Origin: "https://evil.example" }] as Record<string, string>[]) {
      const response = await server.send(method, path, {
        headers: { Cookie: ada.cookie, ...origin },
        body: JSON.stringify({ email: "ada@example.com" }),
      });
      expect([path, response.status]).toEqual([path, 403]);
    }
  }
  expect(server.mailbox.sent).toEqual([]);
  expect(await status(server, ada)).toBe(200);
});

describe("PUT /api/account/username", () => {
  test("changes the name everywhere, freeing the old one", async () => {
    const server = api();
    const ada = await server.signIn("Ada");
    await server.post("/api/results", JSON.stringify({ items: [DAILY] }), ada.gameHeaders);

    const response = await rename(server, ada, "  Snabb  Älg ");

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ username: "Snabb Älg" });
    const board = await (await server.get("/api/boards/daily/50")).json();
    expect(board).toMatchObject({ rows: [{ name: "Snabb Älg" }] });
    expect((await rename(server, await server.signIn("Bo"), "Ada")).status).toBe(200);
  });

  test("refuses a name taken in another spelling, and changes nothing", async () => {
    const server = api();
    await server.signIn("Snabb Älg");
    const ada = await server.signIn("Ada");

    expect((await rename(server, ada, "snabb-älg")).status).toBe(409);

    const own = await (await server.get("/api/account", { Cookie: ada.cookie })).json();
    expect(own).toMatchObject({ username: "Ada" });
  });

  test.each(["Ada 😀\u200D", "Ada 😀\u{E0061}"])(
    "refuses a name that only looks free, by an invisible character: %j",
    async (lookalike) => {
      const server = api();
      await server.signIn("Ada 😀");

      expect((await rename(server, await server.signIn("Bo"), lookalike)).status).toBe(409);
    },
  );

  test("lets the player respell their own name", async () => {
    const server = api();
    const ada = await server.signIn("Ada");

    expect(await (await rename(server, ada, "ADA")).json()).toEqual({ username: "ADA" });
  });

  test("gives a name to one of two who want it at once", async () => {
    const server = api();
    const devices = [await server.signIn("Ada"), await server.signIn("Bo")];

    const responses = await Promise.all(devices.map((device) => rename(server, device, "Älg")));

    expect(responses.map((response) => response.status).sort()).toEqual([200, 409]);
  });

  test.each([
    ["A", 400],
    ["--", 400],
    [7, 400],
    ["Hitler", 422],
    ["a".repeat(1100), 413],
  ])("refuses %p with %d", async (username, expected) => {
    const server = api();
    expect((await rename(server, await server.signIn(), username)).status).toBe(expected);
  });
});

describe("PUT /api/account/email", () => {
  const OLD = "ada@example.com";
  const NEW = "ny@example.com";

  test("moves the login to the new address, leaving the old one free", async () => {
    const server = api();
    const ada = await server.signIn("Ada");

    const response = await changeEmail(server, ada, await askForCode(server, " Ny@Example.com "));

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ changed: true });
    expect(await loginBy(server, NEW)).toBe(ada.id);
    expect(await loginBy(server, OLD)).toBe("sign-up");
  });

  test("keeps every device signed in, and the passkeys", async () => {
    const server = api();
    const phone = await server.signIn("Ada");
    const laptop = await server.signIn("Ada");
    server.sqlite.run("INSERT INTO passkeys VALUES ('key-1', ?1, 'pub', 0, '[]', 1, 2)", [
      phone.id,
    ]);

    await changeEmail(server, phone, await askForCode(server, NEW));

    const shown = await (await server.get("/api/account", { Cookie: laptop.cookie })).json();
    expect(shown).toMatchObject({ id: phone.id, otherSessions: 1, passkeys: [{ id: "key-1" }] });
  });

  test("needs a login in the last ten minutes, and leaves the code unused without one", async () => {
    const server = api();
    const ada = await server.signIn("Ada");
    server.passTime(10 * MINUTE);
    const login = await askForCode(server, NEW);

    for (const code of [login, wrongCode(login), login, login, login, login]) {
      expect((await changeEmail(server, ada, code)).status).toBe(403);
    }

    const again = await server.signIn("Ada");
    expect((await changeEmail(server, again, login)).status).toBe(200);
  });

  test("refuses another account's address once the code is right, and changes nothing", async () => {
    const server = api();
    const ada = await server.signIn("Ada");
    const bo = await server.signIn("Bo");
    const login = await askForCode(server, "bo@example.com");

    // Until then it answers as for an address nobody has.
    const free = await askForCode(server, NEW);
    expect((await changeEmail(server, ada, wrongCode(login))).status).toBe(422);
    expect((await changeEmail(server, ada, wrongCode(free))).status).toBe(422);

    const taken = await changeEmail(server, ada, login);

    expect(taken.status).toBe(409);
    expect(await taken.text()).toBe("");
    expect(await loginBy(server, OLD)).toBe(ada.id);
    expect(await loginBy(server, "bo@example.com")).toBe(bo.id);
  });

  test("says when the address is the account's already", async () => {
    const server = api();
    const ada = await server.signIn("Ada");

    const response = await changeEmail(server, ada, await askForCode(server, OLD));

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ changed: false });
    expect(await loginBy(server, OLD)).toBe(ada.id);
  });

  test("takes a code once, also for signing up", async () => {
    const server = api();
    const ada = await server.signIn("Ada");
    const login = await askForCode(server, NEW);
    await changeEmail(server, ada, login);
    await changeEmail(server, ada, await askForCode(server, "nyare@example.com"));

    expect((await changeEmail(server, ada, login)).status).toBe(410);
    expect((await postLogin(server, "/api/login/verify", login)).status).toBe(410);
    const signUp = { loginId: login.loginId, username: "Cy", noticeDate: "2026-12-20" };
    expect((await postLogin(server, "/api/account", signUp)).status).toBe(410);
  });

  test("takes five wrong codes and refuses the sixth try, even with the right one", async () => {
    const server = api();
    const ada = await server.signIn("Ada");
    const login = await askForCode(server, NEW);
    for (let tries = 0; tries < 5; tries++) {
      expect((await changeEmail(server, ada, wrongCode(login))).status).toBe(422);
    }

    expect((await changeEmail(server, ada, login)).status).toBe(410);
  });

  test("gives an address to one of two accounts that want it at once", async () => {
    const server = api();
    const ada = await server.signIn("Ada");
    const bo = await server.signIn("Bo");
    const logins = [await askForCode(server, NEW), await askForCode(server, NEW)] as const;

    const answers = await Promise.all([
      changeEmail(server, ada, logins[0]),
      changeEmail(server, bo, logins[1]),
    ]);

    expect(answers.map((answer) => answer.status).sort()).toEqual([200, 409]);
  });

  test("shares the limit on tries from one IP address with logging in", async () => {
    const server = api();
    const ada = await server.signIn("Ada");
    const from = { "CF-Connecting-IP": "203.0.113.77" };
    const guess = { loginId: "x".repeat(22), code: "12345678" };
    for (let tries = 0; tries < 60; tries++) await changeEmail(server, ada, guess, from);

    expect((await changeEmail(server, ada, guess, from)).status).toBe(429);
  });

  test("is closed without a way to send codes", async () => {
    const server = api();
    const ada = await server.signIn("Ada");
    const { loginId, code } = await askForCode(server, NEW);
    const closed = createWorker({
      clock: () => DEC_20,
      gameData: gameDataFrom(testSource()),
      deployment: testDeployment(),
    });

    const response = await closed.fetch(
      new Request(`${TEST_SITE}/api/account/email`, {
        method: "PUT",
        headers: ada.accountHeaders,
        body: JSON.stringify({ loginId, code }),
      }),
      testEnv(server.d1),
    );

    expect(response.status).toBe(503);
    expect(await loginBy(server, OLD)).toBe(ada.id);
  });

  test.each([
    {},
    { loginId: "short", code: "12345678" },
    { loginId: "x".repeat(22), code: "1234 5678" },
    { loginId: "x".repeat(22) },
  ])("refuses %j", async (body) => {
    const server = api();

    expect((await changeEmail(server, await server.signIn("Ada"), body)).status).toBe(400);
  });
});

describe("signing out", () => {
  test("ends this session only and clears the cookie", async () => {
    const server = api();
    const phone = await server.signIn("Ada");
    const laptop = await server.signIn("Ada");

    const response = await remove(server, "/api/account/session", phone.accountHeaders);

    expect(response.status).toBe(204);
    expect(response.headers.getSetCookie()).toEqual([CLEARED]);
    expect([await status(server, phone), await status(server, laptop)]).toEqual([401, 200]);
  });

  test("works without a live session too", async () => {
    const server = api();
    const ada = await server.signIn("Ada");
    server.sqlite.run("DELETE FROM sessions");
    for (const headers of [
      { Origin: TEST_SITE },
      { ...ada.accountHeaders, [ACCOUNT_HEADER]: ada.id },
    ] as Record<string, string>[]) {
      const response = await remove(server, "/api/account/session", headers);
      expect(response.status).toBe(204);
      expect(response.headers.getSetCookie()).toEqual([CLEARED]);
    }
  });

  test("in a tab still showing another account leaves the browser's session alone", async () => {
    const server = api();
    const ada = await server.signIn("Ada");
    const bo = await server.signIn("Bo");

    const response = await remove(server, "/api/account/session", {
      ...bo.accountHeaders,
      [ACCOUNT_HEADER]: ada.id,
    });

    expect(response.status).toBe(401);
    expect(response.headers.has("Set-Cookie")).toBe(false);
    expect(await status(server, bo)).toBe(200);
  });

  test("everywhere else ends every other session of the account", async () => {
    const server = api();
    const phone = await server.signIn("Ada");
    const laptop = await server.signIn("Ada");
    const bo = await server.signIn("Bo");

    const response = await remove(server, "/api/account/sessions", phone.accountHeaders);

    expect(response.status).toBe(204);
    expect([
      await status(server, phone),
      await status(server, laptop),
      await status(server, bo),
    ]).toEqual([200, 401, 200]);
  });
});

/** Gives the account something in every table that can hold it, with Bo and Cy as its friends. */
async function accountWithEverything(server: Server) {
  const ada = await server.signIn("Ada");
  const bo = await server.signIn("Bo");
  const cy = await server.signIn("Cy");
  const di = await server.signIn("Di");
  await server.post("/api/results", JSON.stringify({ items: [DAILY] }), ada.gameHeaders);
  const { sqlite } = server;
  sqlite.run(
    `INSERT INTO passkeys VALUES ('key-1', ?, 'pub', 3, '["internal","hybrid"]', ?, NULL)`,
    [ada.id, DEC_20],
  );
  sqlite.run("INSERT INTO passkey_challenges VALUES ('challenge', ?, ?)", [ada.id, DEC_20 + DAY]);
  sqlite.run("INSERT INTO claimed_players VALUES (?, ?)", [PLAYER_HASH, ada.id]);
  sqlite.run(
    // Trip 50 is there already, from the result.
    "INSERT INTO history_entries VALUES (?1, 49, '🟥🟥', 0, 0, NULL, 3, 0, NULL)",
    [ada.id],
  );
  sqlite.run("INSERT INTO friendships VALUES (?1, ?2, ?3), (?2, ?1, ?3)", [ada.id, bo.id, DEC_20]);
  sqlite.run("INSERT INTO friend_requests VALUES (?, ?, ?, ?)", [ada.id, cy.id, DEC_20, DEC_20]);
  sqlite.run("INSERT INTO friend_requests VALUES (?, ?, ?, NULL)", [di.id, ada.id, DEC_20]);
  sqlite.run("INSERT INTO friend_invites VALUES (?, 'invite-token', ?)", [ada.id, DEC_20 + DAY]);
  return { ada, bo, cy, di };
}

describe("GET /api/account/export", () => {
  const exported = async (server: Server, { cookie }: SignedInDevice) =>
    (await (await server.get("/api/account/export", { Cookie: cookie })).json()) as Record<
      string,
      unknown
    >;

  test("holds everything stored for the account", async () => {
    const server = api();
    const { ada } = await accountWithEverything(server);

    expect(await exported(server, ada)).toEqual({
      account: {
        id: ada.id,
        username: "Ada",
        usernameKey: "ada",
        createdAt: RECEIVED,
        historyRevision: 2,
        noticeDate: "2026-12-20",
        // printf %s ada@example.com | sha256sum
        emailHash: "b5fc85e55755f9e0d030a10ab4429b6b2944855f9a0d60077fe832becbc41d72",
        acceptsFriendRequests: true,
      },
      passkeys: [
        {
          id: "key-1",
          publicKey: "pub",
          counter: 3,
          transports: ["internal", "hybrid"],
          createdAt: RECEIVED,
          lastUsedAt: null,
        },
      ],
      sessions: [
        {
          createdAt: RECEIVED,
          authenticatedAt: RECEIVED,
          renewedOn: "2026-12-20",
          expiresAt: new Date(DEC_20 + 365 * DAY).toISOString(),
        },
      ],
      claimedPlayers: [PLAYER_HASH],
      history: [
        {
          trip: 49,
          emojiLine: "🟥🟥",
          hints: 0,
          won: false,
          extra: null,
          away: 3,
          perfect: false,
        },
        {
          trip: 50,
          emojiLine: "✅🟧✅✅✅",
          hints: 1,
          won: true,
          extra: 1,
          away: null,
          perfect: false,
          guesses: DAILY.guesses,
        },
      ],
      friends: [{ username: "Bo", since: RECEIVED }],
      friendRequests: {
        sent: [{ username: "Cy", sentAt: RECEIVED }],
        received: [{ username: "Di", sentAt: RECEIVED }],
        declined: [],
      },
      invite: { token: "invite-token", expiresAt: new Date(DEC_20 + DAY).toISOString() },
      profile: {
        statistics: "friends",
        recentTrips: "friends",
        answeredAt: RECEIVED,
      },
      player: {
        idHash: ada.playerHash,
        firstSeen: "2026-12-20",
        lastSeen: "2026-12-20",
        nickname: "Ada",
      },
      dailyResults: [expect.objectContaining({ trip: 50, extra: 1, hintsUsed: 1 })],
      tripResults: [],
      itineraryResults: [],
    });
  });

  test("tells that the account takes no friend requests", async () => {
    const server = api();
    const ada = await server.signIn("Ada");
    server.sqlite.run("UPDATE accounts SET accepts_friend_requests = 0");

    expect(await exported(server, ada)).toMatchObject({
      account: { acceptsFriendRequests: false },
    });
  });

  test("tells that the account hasn't been asked about its profile", async () => {
    const server = api();
    const ada = await server.signIn("Ada");
    server.sqlite.run("DELETE FROM profile_visibility");

    expect(await exported(server, ada)).toMatchObject({ profile: null });
  });

  test("has every field stored of the trips a device synced, away included", async () => {
    const server = api();
    const ada = await server.signIn("Ada");
    const entries = [
      {
        trip: 49,
        emojiLine: "🟥🟥🟥🟥🟥🟥🟥🟥✅",
        hints: 0,
        guesses: ["X1", "X2", "X3", "X4", "X5", "X6", "X7", "X8", "B"],
      },
      { trip: 50, emojiLine: "✅🟥✅✅✅", hints: 1 },
    ];
    const synced = await server.post(
      "/api/account/sync",
      JSON.stringify({ revision: null, entries }),
      { ...ada.gameHeaders, Origin: TEST_SITE },
    );
    expect(await synced.json()).toMatchObject({ rejected: [] });

    const { history } = (await exported(server, ada)) as { history: object[] };

    expect(history).toEqual([
      { ...entries[0], won: false, extra: null, away: 3, perfect: false },
      { ...entries[1], won: true, extra: 1, away: null, perfect: false },
    ]);
    const columns = server.sqlite
      .query<{ name: string }, []>("SELECT name FROM pragma_table_info('history_entries')")
      .all()
      .filter(({ name }) => name !== "account_id");
    expect(Object.keys(history[0]!)).toHaveLength(columns.length);
  });

  test("has the requests the player declined, and an expired link while it is stored", async () => {
    const server = api();
    const { ada, di } = await accountWithEverything(server);
    server.sqlite.run("UPDATE friend_requests SET declined_at = ? WHERE from_id = ?", [
      DEC_20 + MINUTE,
      di.id,
    ]);
    server.sqlite.run("UPDATE friend_invites SET expires_at = ?", [DEC_20]);
    const declinedAt = new Date(DEC_20 + MINUTE).toISOString();

    expect(await exported(server, ada)).toMatchObject({
      friendRequests: {
        received: [],
        declined: [{ username: "Di", sentAt: RECEIVED, declinedAt }],
      },
      invite: { token: "invite-token", expiresAt: RECEIVED },
    });

    // Di takes it back, which leaves the row without its time.
    server.sqlite.run("UPDATE friend_requests SET created_at = 0 WHERE from_id = ?", [di.id]);
    expect(await exported(server, ada)).toMatchObject({
      friendRequests: { declined: [{ username: "Di", sentAt: null, declinedAt }] },
    });
  });

  test("tells nobody that someone declined their request, also once it is taken back", async () => {
    const server = api();
    const { ada, cy } = await accountWithEverything(server);
    const requests = async () => (await exported(server, ada)).friendRequests as { sent: object[] };

    expect((await requests()).sent).toEqual([{ username: "Cy", sentAt: RECEIVED }]);
    server.sqlite.run("UPDATE friend_requests SET created_at = 0 WHERE to_id = ?", [cy.id]);
    expect((await requests()).sent).toEqual([]);
  });

  test("has no login secret, not even hashed, and nobody else's ID or hash", async () => {
    const server = api();
    const { ada, bo, cy, di } = await accountWithEverything(server);
    await askForCode(server, "ada@example.com");
    server.sqlite.run("UPDATE friend_requests SET declined_at = 1 WHERE from_id = ?", [di.id]);
    const stored = (sql: string) =>
      server.sqlite
        .query<Record<string, string>, []>(sql)
        .all()
        .flatMap((row) => Object.values(row));

    const contents = JSON.stringify(await exported(server, ada));

    for (const secret of [
      ...stored("SELECT token_hash FROM sessions"),
      ...stored("SELECT code_hash, login_hash FROM login_codes"),
      ...stored("SELECT challenge_hash FROM passkey_challenges"),
      ada.cookie.split("=")[1]!,
      ...[bo, cy, di].flatMap(({ id, playerHash }) => [id, playerHash]),
    ]) {
      expect(contents).not.toContain(secret);
    }
  });
});

describe("DELETE /api/account", () => {
  test("needs a login in the last ten minutes", async () => {
    const server = api();
    const ada = await server.signIn("Ada");
    server.passTime(10 * MINUTE);

    const late = await remove(server, "/api/account", ada.accountHeaders);

    expect(late.status).toBe(403);
    expect(await status(server, ada)).toBe(200);
    const again = await server.signIn("Ada");
    expect((await remove(server, "/api/account", again.accountHeaders)).status).toBe(204);
  });

  test("leaves no trace of the account or its address in any table", async () => {
    const server = api();
    const { ada, bo } = await accountWithEverything(server);
    await askForCode(server, "ada@example.com");
    const { sqlite } = server;
    const tables = sqlite
      .query<{ name: string }, []>("SELECT name FROM sqlite_master WHERE type = 'table'")
      .all();
    const tablesHolding = (value: string) =>
      tables
        .map(({ name }) => name)
        .filter((name) =>
          JSON.stringify(sqlite.query(`SELECT * FROM "${name}"`).all()).includes(value),
        );
    const { email_hash } = sqlite
      .query<{ email_hash: string }, [string]>("SELECT email_hash FROM accounts WHERE id = ?")
      .get(ada.id)!;
    expect(tablesHolding(ada.id).length).toBeGreaterThan(7);
    expect(tablesHolding(email_hash).sort()).toEqual(["accounts", "login_codes"]);

    const response = await remove(server, "/api/account", ada.accountHeaders);

    expect(response.status).toBe(204);
    expect(response.headers.getSetCookie()).toEqual([CLEARED]);
    for (const value of [ada.id, ada.playerHash, email_hash]) {
      expect(tablesHolding(value)).toEqual([]);
    }
    expect(await status(server, bo)).toBe(200);
    // Its daily result stays counted, as an anonymous number.
    expect(await (await server.get("/api/daily/50")).json()).toMatchObject({ players: 1 });
  });

  test("uses up the address's codes, right ones included, which still count for everyone", async () => {
    const server = api();
    const verified = await askForCode(server, "ada@example.com");
    expect((await postLogin(server, "/api/login/verify", verified)).status).toBe(200);
    const ada = await server.signIn("Ada");
    const unused = await askForCode(server, "ada@example.com");
    await askForCode(server, "bo@example.com");

    await remove(server, "/api/account", ada.accountHeaders);

    const signUp = { loginId: verified.loginId, username: "Ada", noticeDate: "2026-12-20" };
    expect((await postLogin(server, "/api/account", signUp)).status).toBe(410);
    expect((await postLogin(server, "/api/login/verify", unused)).status).toBe(410);
    expect(
      server.sqlite.query("SELECT COUNT(*) AS sent FROM login_codes WHERE code_hash <> ''").get(),
    ).toEqual({ sent: 3 });
  });

  test("lets the address and the name start over", async () => {
    const server = api();
    const ada = await server.signIn("Ada");
    await remove(server, "/api/account", ada.accountHeaders);

    const login = await askForCode(server, "ada@example.com");
    const verified = await postLogin(server, "/api/login/verify", login);
    expect(await verified.json()).toMatchObject({ kind: "sign-up" });
    const signUp = { loginId: login.loginId, username: "Ada", noticeDate: "2026-12-20" };

    const created = await postLogin(server, "/api/account", signUp);

    expect(created.status).toBe(201);
    expect((await created.json()) as object).not.toMatchObject({ id: ada.id });
  });
});
