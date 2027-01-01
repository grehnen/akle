import { describe, expect, test } from "bun:test";
import { ACCOUNT_HEADER } from "../../api/accountContract";
import { PLAYER_ID_HEADER } from "../../api/contract";
import { api, DEC_20, PLAYER_HASH, PLAYER_ID, TEST_SITE } from "../testApi";

const MINUTE = 60 * 1000;
type Server = ReturnType<typeof api>;
type Headers = Record<string, string>;

const post = ({ send }: Server, path: string, body: unknown, headers: Headers = {}) =>
  send("POST", path, { body: JSON.stringify(body), headers: { Origin: TEST_SITE, ...headers } });

/** Asks for a code to `email`: the login ID, and the code from the mailbox. */
async function askForCode(server: Server, email = "ada@example.com") {
  const response = await post(server, "/api/login/code", { email });
  const { loginId } = (await response.json()) as { loginId: string };
  return { loginId, code: server.mailbox.sent.at(-1)!.code };
}

const verify = (server: Server, body: object, headers?: Headers) =>
  post(server, "/api/login/verify", body, headers);

/** A login ID whose code was right, for an address without an account. */
async function verified(server: Server, email?: string) {
  const login = await askForCode(server, email);
  expect((await verify(server, login)).status).toBe(200);
  return login.loginId;
}

const signUp = (server: Server, loginId: string, username = "Ada", headers?: Headers) =>
  post(server, "/api/account", { loginId, username, noticeDate: "2026-12-20" }, headers);

/** Another code than `code`. */
const wrong = (code: string) => (code === "00000000" ? "11111111" : "00000000");

const cookieOf = (response: Response) => response.headers.get("Set-Cookie")!.split(";")[0]!;
const rows = ({ sqlite }: Server, table: string) => sqlite.query(`SELECT * FROM ${table}`).all();
const accountStatus = async ({ get }: Server, cookie: string) =>
  (await get("/api/account", { Cookie: cookie })).status;

describe("POST /api/login/verify", () => {
  test("signs in to the address's account with a year's session cookie", async () => {
    const server = api();
    const { id } = await server.signIn("Ada");

    const response = await verify(server, await askForCode(server));

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      kind: "signed-in",
      account: { id, username: "Ada" },
    });
    expect(response.headers.get("Set-Cookie")).toMatch(
      /^__Host-akle-session=[\w-]{43}; Path=\/; Secure; HttpOnly; SameSite=Lax; Max-Age=31536000$/,
    );
    expect(await accountStatus(server, cookieOf(response))).toBe(200);
  });

  test("offers sign-up, without a session, for an address without an account", async () => {
    const server = api();

    const response = await verify(server, await askForCode(server));

    expect(await response.json()).toEqual({ kind: "sign-up", suggestedUsername: null });
    expect(response.headers.has("Set-Cookie")).toBe(false);
    expect(rows(server, "accounts")).toEqual([]);
  });

  test("takes five wrong codes and refuses the sixth try, even with the right one", async () => {
    const server = api();
    await server.signIn("Ada");
    const { loginId, code } = await askForCode(server);

    for (let tries = 0; tries < 5; tries++) {
      expect((await verify(server, { loginId, code: wrong(code) })).status).toBe(422);
    }

    expect((await verify(server, { loginId, code })).status).toBe(410);
  });

  test("takes the right code on the fifth try", async () => {
    const server = api();
    const { loginId, code } = await askForCode(server);
    for (let tries = 0; tries < 4; tries++) await verify(server, { loginId, code: wrong(code) });

    expect((await verify(server, { loginId, code })).status).toBe(200);
  });

  test("counts tries made at once", async () => {
    const server = api();
    const { loginId, code } = await askForCode(server);

    const responses = await Promise.all(
      Array.from({ length: 20 }, () => verify(server, { loginId, code: wrong(code) })),
    );

    const count = (status: number) => responses.filter((each) => each.status === status).length;
    expect([count(422), count(410)]).toEqual([5, 15]);
  });

  test.each([
    ["with an account", true],
    ["without one", false],
  ])("uses a code once, also when tried at once, for an address %s", async (_which, known) => {
    const server = api();
    if (known) await server.signIn("Ada");
    const sessions = rows(server, "sessions").length;
    const login = await askForCode(server);

    const responses = await Promise.all(Array.from({ length: 4 }, () => verify(server, login)));

    expect(responses.map(({ status }) => status).sort()).toEqual([200, 410, 410, 410]);
    expect((await verify(server, login)).status).toBe(410);
    expect(rows(server, "sessions")).toHaveLength(sessions + (known ? 1 : 0));
  });

  test("refuses a code after ten minutes", async () => {
    const server = api();
    const early = await askForCode(server);
    server.passTime(10 * MINUTE - 1);
    expect((await verify(server, early)).status).toBe(200);

    const late = await askForCode(server);
    server.passTime(10 * MINUTE);
    expect((await verify(server, late)).status).toBe(410);
  });

  test("refuses a code with another browser's login ID", async () => {
    const server = api();
    const mine = await askForCode(server, "ada@example.com");
    const theirs = await askForCode(server, "ada@example.com");
    if (mine.code === theirs.code) return;

    const crossed = await verify(server, { loginId: theirs.loginId, code: mine.code });

    expect(crossed.status).toBe(422);
    expect((await verify(server, { loginId: "x".repeat(22), code: mine.code })).status).toBe(410);
  });

  test("refuses a code that was never sent", async () => {
    const server = api();
    const { loginId, code } = await askForCode(server);
    server.sqlite.run("UPDATE login_codes SET code_hash = '', used_at = 1");

    expect((await verify(server, { loginId, code })).status).toBe(410);
  });

  test("answers a wrong or late code alike with and without an account", async () => {
    const answers = [];
    for (const email of ["ada@example.com", "nobody@example.com"]) {
      const server = api();
      await server.signIn("Ada");
      const { loginId, code } = await askForCode(server, email);
      const seen = [];
      for (const wait of [0, 0, 10 * MINUTE]) {
        server.passTime(wait);
        const response = await verify(server, {
          loginId,
          code: wrong(code),
          confirmAccount: "someone",
        });
        seen.push([response.status, [...response.headers], await response.text()]);
      }
      answers.push(seen);
    }
    expect(answers[0]).toEqual(answers[1]!);
    expect(answers[0]!.map(([status]) => status)).toEqual([422, 422, 410]);
  });

  test.each([
    {},
    { loginId: "x".repeat(22) },
    { loginId: "x".repeat(22), code: 12345678 },
    { loginId: "x".repeat(22), code: "1234 5678" },
    { loginId: "short", code: "12345678" },
    { loginId: "x".repeat(22), code: "12345678", confirmAccount: 1 },
  ])("refuses the malformed body %j", async (body) => {
    expect((await verify(api(), body)).status).toBe(400);
  });

  test("checks at most 60 codes an hour from one IP address", async () => {
    const server = api();
    const from = (ip: string) => ({ "CF-Connecting-IP": ip });
    const guess = { loginId: "x".repeat(22), code: "12345678" };
    for (let tries = 0; tries < 60; tries++) {
      expect((await verify(server, guess, from("203.0.113.9"))).status).toBe(410);
    }

    const over = await verify(server, guess, from("203.0.113.9"));

    expect(over.status).toBe(429);
    expect(over.headers.get("Retry-After")).toBe("3600");
    expect((await verify(server, guess, from("203.0.113.10"))).status).toBe(410);
  });

  test("ends the session the browser already has, and no other", async () => {
    const server = api();
    const bo = await server.signIn("Bo");
    const boElsewhere = await server.signIn("Bo");
    await server.signIn("Ada");

    await verify(server, await askForCode(server), { Cookie: bo.cookie });

    expect(await accountStatus(server, bo.cookie)).toBe(401);
    expect(await accountStatus(server, boElsewhere.cookie)).toBe(200);
  });

  test("ignores a player ID that was merged into an account", async () => {
    const server = api();
    const { id } = await server.signIn("Ada");
    server.sqlite.run("INSERT INTO claimed_players VALUES (?, ?)", [PLAYER_HASH, id]);

    const response = await verify(server, await askForCode(server), {
      [PLAYER_ID_HEADER]: PLAYER_ID,
    });

    expect(await response.json()).toMatchObject({ kind: "signed-in", account: { id } });
  });

  describe("confirming who is there", () => {
    test("signs in to the account named", async () => {
      const server = api();
      const ada = await server.signIn("Ada");
      const login = await askForCode(server);

      expect((await verify(server, { ...login, confirmAccount: ada.id })).status).toBe(200);
    });

    test.each(["ada@example.com", "nobody@example.com"])(
      "refuses %s's code for another account, changing no session",
      async (email) => {
        const server = api();
        await server.signIn("Ada");
        const bo = await server.signIn("Bo");
        const login = await askForCode(server, email);

        const response = await verify(
          server,
          { ...login, confirmAccount: bo.id },
          { Cookie: bo.cookie },
        );

        expect(response.status).toBe(409);
        expect(await response.text()).toBe("");
        expect(response.headers.has("Set-Cookie")).toBe(false);
        expect(await accountStatus(server, bo.cookie)).toBe(200);
        expect((await verify(server, login)).status).toBe(410);
      },
    );
  });

  describe("suggests as username", () => {
    const suggestion = async (server: Server) => {
      const response = await verify(server, await askForCode(server), {
        [PLAYER_ID_HEADER]: PLAYER_ID,
      });
      return ((await response.json()) as { suggestedUsername: string | null }).suggestedUsername;
    };
    const withNickname = (nickname: string | null) => {
      const server = api();
      server.sqlite.run("INSERT INTO players VALUES (?, '2026-12-01', '2026-12-01', ?)", [
        PLAYER_HASH,
        nickname,
      ]);
      return server;
    };

    test("the player's nickname", async () => {
      expect(await suggestion(withNickname("Snabb Älg7"))).toBe("Snabb Älg7");
    });

    test("nothing when it is taken, folded, or can't be a username", async () => {
      const taken = withNickname("Snabb Älg7");
      await taken.signIn("snabbälg-7");
      expect(await suggestion(taken)).toBeNull();
      expect(await suggestion(withNickname("--"))).toBeNull();
      expect(await suggestion(withNickname(null))).toBeNull();
      expect(await suggestion(api())).toBeNull();
    });
  });
});

describe("POST /api/account", () => {
  test("creates the account with a player of its own, and signs in", async () => {
    const server = api();

    const response = await signUp(server, await verified(server), "  Snabb   Älg7 ");

    expect(response.status).toBe(201);
    const account = (await response.json()) as { id: string; username: string };
    expect(account).toEqual({ id: expect.any(String), username: "Snabb Älg7" });
    const cookie = cookieOf(response);
    const own = await server.get("/api/account", { Cookie: cookie });
    expect(await own.json()).toEqual({
      ...account,
      createdAt: DEC_20,
      passkeys: [],
      otherSessions: 0,
      profile: null,
      acceptsFriendRequests: true,
    });
    const board = await server.get("/api/boards/daily/50", {
      Cookie: cookie,
      [ACCOUNT_HEADER]: account.id,
    });
    expect(await board.json()).toMatchObject({ nickname: "Snabb Älg7" });
  });

  test.each(["Ada 😀\u200D", "Ada 😀\u{E0061}"])(
    "refuses a taken name with an invisible character added: %j",
    async (lookalike) => {
      const server = api();
      expect((await signUp(server, await verified(server), "Ada 😀")).status).toBe(201);

      const loginId = await verified(server, "bo@example.com");

      expect((await signUp(server, loginId, lookalike)).status).toBe(409);
    },
  );

  test("lets the address sign in from then on", async () => {
    const server = api();
    const { id } = (await (await signUp(server, await verified(server))).json()) as { id: string };

    const response = await verify(server, await askForCode(server, "ADA@example.com"));

    expect(await response.json()).toEqual({ kind: "signed-in", account: { id, username: "Ada" } });
  });

  test("needs the right code first", async () => {
    const server = api();
    const { loginId, code } = await askForCode(server);
    expect((await signUp(server, loginId)).status).toBe(410);
    await verify(server, { loginId, code: wrong(code) });

    expect((await signUp(server, loginId)).status).toBe(410);

    expect(rows(server, "players")).toEqual([]);
    expect(rows(server, "accounts")).toEqual([]);
  });

  test("may come up to 30 minutes after the code", async () => {
    const server = api();
    const late = await verified(server, "late@example.com");
    server.passTime(1);
    const inTime = await verified(server);
    server.passTime(30 * MINUTE - 1);

    expect((await signUp(server, late, "Bo")).status).toBe(410);
    expect((await signUp(server, inTime)).status).toBe(201);
  });

  test("works once per code", async () => {
    const server = api();
    const loginId = await verified(server);

    const responses = await Promise.all([
      signUp(server, loginId, "Ada"),
      signUp(server, loginId, "Bo"),
    ]);

    expect(responses.map(({ status }) => status).sort()).toEqual([201, 410]);
    expect(rows(server, "accounts")).toHaveLength(1);
    expect(rows(server, "players")).toHaveLength(1);
  });

  test("gives a name to one of two who want it at once; the other can choose again", async () => {
    const server = api();
    const ada = await verified(server, "ada@example.com");
    const bo = await verified(server, "bo@example.com");

    const responses = await Promise.all([
      signUp(server, ada, "Snabb Älg"),
      signUp(server, bo, "snabbälg"),
    ]);

    expect(responses.map(({ status }) => status).sort()).toEqual([201, 409]);
    expect(rows(server, "players")).toHaveLength(1);
    expect(rows(server, "sessions")).toHaveLength(1);
    const loser = responses[0]!.status === 409 ? ada : bo;
    expect((await signUp(server, loser, "Lugn Älg")).status).toBe(201);
  });

  test("makes one account of two sign-ups for one address at once", async () => {
    const server = api();
    const first = await verified(server);
    const second = await verified(server);

    const responses = await Promise.all([
      signUp(server, first, "Ada"),
      signUp(server, second, "Bo"),
    ]);

    expect(responses.map(({ status }) => status).sort()).toEqual([201, 410]);
    expect(rows(server, "accounts")).toHaveLength(1);
    expect(rows(server, "players")).toHaveLength(1);
  });

  test.each([
    ["A", 400],
    ["--", 400],
    ["Аda", 400],
    ["Hitler", 422],
  ])("refuses the username %p with %d, and the code still stands", async (username, status) => {
    const server = api();
    const loginId = await verified(server);

    expect((await signUp(server, loginId, username)).status).toBe(status);

    expect((await signUp(server, loginId, "Ada")).status).toBe(201);
  });

  test.each([undefined, "yesterday", "2026-13-01", 20261220])(
    "refuses the notice date %p",
    async (noticeDate) => {
      const server = api();
      const loginId = await verified(server);

      const response = await post(server, "/api/account", {
        loginId,
        username: "Ada",
        noticeDate,
      });

      expect(response.status).toBe(400);
    },
  );

  describe("about the profile", () => {
    const signUpTold = (server: Server, loginId: string, toldAboutProfile?: unknown) =>
      post(server, "/api/account", {
        loginId,
        username: "Ada",
        noticeDate: "2026-12-20",
        toldAboutProfile,
      });

    test("shows it to friends when the form said so", async () => {
      const server = api();

      const response = await signUpTold(server, await verified(server), true);

      expect(response.status).toBe(201);
      const own = await server.get("/api/account", { Cookie: cookieOf(response) });
      expect(await own.json()).toMatchObject({
        profile: { statistics: "friends", recentTrips: "friends" },
      });
      expect(rows(server, "profile_visibility")).toMatchObject([{ answered_at: DEC_20 }]);
    });

    test("leaves the question for later when an older form didn't", async () => {
      const server = api();

      expect((await signUpTold(server, await verified(server))).status).toBe(201);

      expect(rows(server, "profile_visibility")).toEqual([]);
    });

    test("stores nothing without a usable code", async () => {
      const server = api();
      const { loginId } = await askForCode(server);

      expect((await signUpTold(server, loginId, true)).status).toBe(410);

      for (const table of ["players", "accounts", "profile_visibility"]) {
        expect(rows(server, table)).toEqual([]);
      }
    });

    test.each([false, null, "true", 1])("refuses %p for having been told", async (told) => {
      const server = api();

      expect((await signUpTold(server, await verified(server), told)).status).toBe(400);
      expect(rows(server, "accounts")).toEqual([]);
    });
  });

  test("ends the session the browser already has", async () => {
    const server = api();
    const bo = await server.signIn("Bo");

    await signUp(server, await verified(server), "Ada", { Cookie: bo.cookie });

    expect(await accountStatus(server, bo.cookie)).toBe(401);
  });
});

test("no answer or log on the way holds an address, its hash or a code", async () => {
  const server = api();
  const logged: unknown[] = [];
  const methods = ["log", "info", "warn", "error", "debug"] as const;
  const originals = methods.map((method) => console[method]);
  for (const method of methods) console[method] = (...line: unknown[]) => void logged.push(line);
  const answers: string[] = [];
  const keep = async (response: Response) => {
    answers.push(JSON.stringify([...response.headers]) + (await response.clone().text()));
    return response;
  };
  try {
    const login = await askForCode(server);
    await keep(await verify(server, { ...login, code: wrong(login.code) }));
    await keep(await verify(server, login));
    const signedUp = await keep(await signUp(server, login.loginId));
    await keep(await server.get("/api/account", { Cookie: cookieOf(signedUp) }));
    server.sqlite.run("DROP TABLE sessions");
    const failing = await keep(await verify(server, await askForCode(server)));
    expect(failing.status).toBe(500);
  } finally {
    methods.forEach((method, index) => (console[method] = originals[index]!));
  }
  expect(logged).toEqual([]);
  const { email_hash } = server.sqlite
    .query<{ email_hash: string }, []>("SELECT email_hash FROM accounts")
    .get()!;
  for (const secret of ["ada@", email_hash, ...server.mailbox.sent.map(({ code }) => code)]) {
    expect(answers.join("\n")).not.toContain(secret);
  }
});
