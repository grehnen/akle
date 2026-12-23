import { describe, expect, test } from "bun:test";
import { PLAYER_ID_HEADER } from "../../api/contract";
import { softwareAuthenticator, type Tampering } from "../../testSupport/softwareAuthenticator";
import { gameDataFrom } from "../gameData";
import {
  api,
  DEC_20,
  PLAYER_HASH,
  PLAYER_ID,
  type SignedInDevice,
  TEST_SITE,
  testDeployment,
  testEnv,
  testSource,
} from "../testApi";
import { createWorker } from "../worker";

type Server = ReturnType<typeof api>;

const MINUTE = 60 * 1000;

const registrationOptions = async (server: Server, device: SignedInDevice) => {
  const response = await server.post("/api/account/passkeys/options", "", device.accountHeaders);
  expect(response.status).toBe(200);
  return (await response.json()) as { challenge: string; [key: string]: unknown };
};

const addPasskey = (server: Server, device: SignedInDevice, response: object) =>
  server.post("/api/account/passkeys", JSON.stringify({ response }), device.accountHeaders);

const passkeyIds = ({ sqlite }: Server) =>
  sqlite
    .query<{ credential_id: string }, []>("SELECT credential_id FROM passkeys")
    .all()
    .map(({ credential_id }) => credential_id);

const savePasskey = ({ sqlite }: Server, { id }: SignedInDevice, credentialId: string) =>
  sqlite.run("INSERT INTO passkeys VALUES (?, ?, 'key', 0, '[]', 0, NULL)", [credentialId, id]);

describe("adding a passkey", () => {
  test("saves what the authenticator made for the account", async () => {
    const server = api();
    const ada = await server.signIn();
    const authenticator = await softwareAuthenticator(TEST_SITE);

    const options = await registrationOptions(server, ada);
    const response = await addPasskey(server, ada, await authenticator.register(options));

    expect(response.status).toBe(201);
    expect((await registrationOptions(server, ada)).excludeCredentials).toEqual([
      { id: authenticator.id, type: "public-key", transports: ["internal", "hybrid"] },
    ]);
  });

  /** Ada, signed in, with options to add a passkey and an authenticator to make it. */
  async function adding() {
    const server = api();
    const ada = await server.signIn();
    const options = await registrationOptions(server, ada);
    return { server, ada, options, authenticator: await softwareAuthenticator(TEST_SITE) };
  }

  test("asks for a discoverable passkey on this site, with the account ID as user handle", async () => {
    const { ada, options } = await adding();

    expect(options).toMatchObject({
      rp: { id: "akle.example", name: "Åkle" },
      user: { id: Buffer.from(ada.id).toString("base64url"), name: "Ada", displayName: "Ada" },
      attestation: "none",
      authenticatorSelection: { residentKey: "required", userVerification: "preferred" },
      timeout: 5 * MINUTE,
    });
  });

  test("needs a recent login", async () => {
    const { server, ada } = await adding();
    server.passTime(10 * MINUTE);

    const response = await server.post("/api/account/passkeys/options", "", ada.accountHeaders);

    expect(response.status).toBe(403);
  });

  test("needs a session", async () => {
    const { server, options, authenticator } = await adding();
    const body = JSON.stringify({ response: await authenticator.register(options) });
    const headers = { Origin: TEST_SITE };

    for (const path of ["/api/account/passkeys/options", "/api/account/passkeys"]) {
      expect((await server.post(path, body, headers)).status).toBe(401);
    }
  });

  test("answers a challenge only once", async () => {
    const { server, ada, options, authenticator } = await adding();
    await addPasskey(server, ada, await authenticator.register(options));

    const another = await softwareAuthenticator(TEST_SITE);
    const response = await addPasskey(server, ada, await another.register(options));

    expect(response.status).toBe(410);
    expect(passkeyIds(server)).toEqual([authenticator.id]);
  });

  test("uses up the challenge even when the response isn't genuine", async () => {
    const { server, ada, options, authenticator } = await adding();
    const forged = await authenticator.register(options, { origin: "https://evil.example" });
    expect((await addPasskey(server, ada, forged)).status).toBe(422);

    const response = await addPasskey(server, ada, await authenticator.register(options));

    expect(response.status).toBe(410);
  });

  test("takes at most five minutes", async () => {
    const { server, ada, options, authenticator } = await adding();
    server.passTime(5 * MINUTE);

    const response = await addPasskey(server, ada, await authenticator.register(options));

    expect(response.status).toBe(410);
  });

  test("refuses another account's challenge", async () => {
    const { server, options, authenticator } = await adding();
    const bo = await server.signIn("Bo");

    const response = await addPasskey(server, bo, await authenticator.register(options));

    expect(response.status).toBe(410);
    expect(passkeyIds(server)).toEqual([]);
  });

  test("keeps only the newest options open", async () => {
    const { server, ada, options, authenticator } = await adding();
    const newer = await registrationOptions(server, ada);

    expect((await addPasskey(server, ada, await authenticator.register(options))).status).toBe(410);
    expect((await addPasskey(server, ada, await authenticator.register(newer))).status).toBe(201);
  });

  const FORGERIES: [string, Tampering][] = [
    ["another origin", { origin: "https://evil.example" }],
    ["another port of this site", { origin: `${TEST_SITE}:8443` }],
    ["another relying party", { rpId: "evil.example" }],
    ["a login instead of a registration", { type: "webauthn.get" }],
  ];
  test.each(FORGERIES)("refuses a response for %s", async (_, tampering) => {
    const { server, ada, options, authenticator } = await adding();

    const response = await addPasskey(
      server,
      ada,
      await authenticator.register(options, tampering),
    );

    expect(response.status).toBe(422);
    expect(passkeyIds(server)).toEqual([]);
  });

  test("ignores what the authenticator says about its maker", async () => {
    const { server, ada, options, authenticator } = await adding();
    const attested = await authenticator.register(options, { attestationFormat: "android-key" });

    expect((await addPasskey(server, ada, attested)).status).toBe(201);
  });

  test("never moves a passkey from the account that has it", async () => {
    const { server, ada, options, authenticator } = await adding();
    await addPasskey(server, ada, await authenticator.register(options));
    const bo = await server.signIn("Bo");

    const response = await addPasskey(
      server,
      bo,
      await authenticator.register(await registrationOptions(server, bo)),
    );

    expect(response.status).toBe(422);
    expect((await registrationOptions(server, bo)).excludeCredentials).toEqual([]);
    expect((await registrationOptions(server, ada)).excludeCredentials).toHaveLength(1);
  });

  test("stops at ten passkeys", async () => {
    const { server, ada } = await adding();
    for (let count = 0; count < 9; count++) savePasskey(server, ada, `passkey-${count}`);
    const options = await registrationOptions(server, ada);
    savePasskey(server, ada, "passkey-9");
    const authenticator = await softwareAuthenticator(TEST_SITE);

    const late = await addPasskey(server, ada, await authenticator.register(options));
    const next = await server.post("/api/account/passkeys/options", "", ada.accountHeaders);

    expect(late.status).toBe(422);
    expect(next.status).toBe(409);
    expect(passkeyIds(server)).toHaveLength(10);
  });

  test("refuses a body that isn't a passkey response", async () => {
    const { server, ada } = await adding();
    const send = async (body: string) =>
      (await server.post("/api/account/passkeys", body, ada.accountHeaders)).status;

    for (const body of ["", "[]", "{}", '{"response":null}', '{"response":[]}']) {
      expect(await send(body)).toBe(400);
    }
    for (const inner of [{}, { clientDataJSON: 1 }, { clientDataJSON: "?" }]) {
      expect(await send(JSON.stringify({ response: { response: inner } }))).toBe(422);
    }
    expect(await send(JSON.stringify({ response: { id: "x".repeat(16 * 1024) } }))).toBe(413);
  });
});

describe("removing a passkey", () => {
  const remove = (server: Server, device: SignedInDevice, id: string) =>
    server.send("DELETE", `/api/account/passkeys/${id}`, { headers: device.accountHeaders });

  test("takes only the one named", async () => {
    const server = api();
    const ada = await server.signIn();
    savePasskey(server, ada, "phone");
    savePasskey(server, ada, "computer");

    expect((await remove(server, ada, "phone")).status).toBe(204);
    expect(passkeyIds(server)).toEqual(["computer"]);
  });

  test("leaves another account's, and answers as for one that doesn't exist", async () => {
    const server = api();
    savePasskey(server, await server.signIn("Ada"), "adas");
    const bo = await server.signIn("Bo");

    expect((await remove(server, bo, "adas")).status).toBe(204);
    expect((await remove(server, bo, "nobodys")).status).toBe(204);
    expect(passkeyIds(server)).toEqual(["adas"]);
  });
});

/** Ada's account with a passkey added, and `logIn`, which uses it from a browser of its own. */
async function withPasskey(server = api()) {
  const ada = await server.signIn();
  const authenticator = await softwareAuthenticator(TEST_SITE);
  const options = await registrationOptions(server, ada);
  expect((await addPasskey(server, ada, await authenticator.register(options))).status).toBe(201);
  const logIn = async (tampering: Tampering = {}, rest: object = {}, headers = {}) => {
    const response = await authenticator.logIn(await loginOptions(server), tampering);
    return sendLogin(server, { response, ...rest }, headers);
  };
  return { server, ada, authenticator, logIn };
}

const requestLoginOptions = (server: Server, headers: Record<string, string> = {}) =>
  server.post("/api/passkeys/login/options", "", { Origin: TEST_SITE, ...headers });

async function loginOptions(server: Server) {
  const response = await requestLoginOptions(server);
  expect(response.status).toBe(200);
  return (await response.json()) as { challenge: string; [key: string]: unknown };
}

const sendLogin = (server: Server, body: object, headers: Record<string, string> = {}) =>
  server.post("/api/passkeys/login", JSON.stringify(body), { Origin: TEST_SITE, ...headers });

const signedInAs = async (response: Response) => {
  expect(response.status).toBe(200);
  return ((await response.json()) as { account: { id: string; username: string } }).account;
};

const sessionCount = ({ sqlite }: Server) =>
  sqlite.query<{ count: number }, []>("SELECT COUNT(*) AS count FROM sessions").get()!.count;

describe("logging in with a passkey", () => {
  test("signs in to the account that has it", async () => {
    const { server, ada, logIn } = await withPasskey();

    const response = await logIn();

    expect(await signedInAs(response)).toEqual({ id: ada.id, username: "Ada" });
    const cookie = response.headers.get("Set-Cookie")!.split(";")[0]!;
    const options = await server.post("/api/account/passkeys/options", "", {
      Cookie: cookie,
      Origin: TEST_SITE,
    });
    expect(options.status).toBe(200);
  });

  test("counts as a recent login", async () => {
    const { server, logIn } = await withPasskey();
    server.passTime(60 * MINUTE);
    const cookie = (await logIn()).headers.get("Set-Cookie")!.split(";")[0]!;

    const response = await server.post("/api/account/passkeys/options", "", {
      Cookie: cookie,
      Origin: TEST_SITE,
    });

    expect(response.status).toBe(200);
  });

  test("ends the session the browser had", async () => {
    const { server, ada, logIn } = await withPasskey();
    expect(sessionCount(server)).toBe(1);

    await logIn({}, {}, { Cookie: ada.cookie });

    expect(sessionCount(server)).toBe(1);
    const old = await server.post("/api/account/passkeys/options", "", ada.accountHeaders);
    expect(old.status).toBe(401);
  });

  test("isn't offered while nobody has a passkey, and stores nothing", async () => {
    const server = api();
    const ada = await server.signIn();
    server.sqlite.run("INSERT INTO passkey_challenges VALUES ('run out', NULL, 0)");
    const before = server.sqlite.query("SELECT * FROM passkey_challenges").all();

    const response = await requestLoginOptions(server);

    expect([response.status, await response.text()]).toEqual([503, ""]);
    expect(server.sqlite.query("SELECT * FROM passkey_challenges").all()).toEqual(before);
    savePasskey(server, ada, "adas");
    expect((await requestLoginOptions(server)).status).toBe(200);
  });

  test("still works once accounts are closed", async () => {
    const { server, ada, authenticator } = await withPasskey();
    const closed = createWorker({
      clock: () => DEC_20,
      gameData: gameDataFrom(testSource()),
      deployment: testDeployment(),
    });
    const send = (path: string, body: string) =>
      closed.fetch(
        new Request(`${TEST_SITE}${path}`, {
          method: "POST",
          body,
          headers: { Origin: TEST_SITE },
        }),
        testEnv(server.d1),
      );
    const code = await send("/api/login/code", JSON.stringify({ email: "ada@example.com" }));
    expect(code.status).toBe(503);

    const options = await send("/api/passkeys/login/options", "");
    expect(options.status).toBe(200);
    const response = await authenticator.logIn(await options.json());

    const login = await send("/api/passkeys/login", JSON.stringify({ response }));
    expect(await signedInAs(login)).toEqual({ id: ada.id, username: "Ada" });
  });

  test("gives options that say nothing about who has an account", async () => {
    const other = await loginOptions((await withPasskey()).server);
    const { server } = await withPasskey();
    const { challenge, ...others } = await loginOptions(server);

    expect(challenge).toMatch(/^[\w-]{43}$/);
    expect(challenge).not.toBe(other.challenge);
    expect(others).toEqual({
      rpId: "akle.example",
      timeout: 5 * MINUTE,
      userVerification: "preferred",
    });
    expect({ ...other, challenge }).toEqual({ ...others, challenge });
  });

  test("answers a challenge only once", async () => {
    const { server, authenticator } = await withPasskey();
    const response = await authenticator.logIn(await loginOptions(server));
    expect((await sendLogin(server, { response })).status).toBe(200);

    const replayed = await sendLogin(server, { response });

    expect(replayed.status).toBe(410);
    expect(replayed.headers.has("Set-Cookie")).toBe(false);
  });

  test("lets only one of two at once use a challenge", async () => {
    const { server, authenticator } = await withPasskey();
    const response = await authenticator.logIn(await loginOptions(server));

    const answers = await Promise.all([
      sendLogin(server, { response }),
      sendLogin(server, { response }),
    ]);

    expect(answers.map(({ status }) => status).sort()).toEqual([200, 410]);
  });

  test("uses up the challenge even when the response isn't genuine", async () => {
    const { server, authenticator } = await withPasskey();
    const options = await loginOptions(server);
    const forged = await authenticator.logIn(options, { origin: "https://evil.example" });
    expect((await sendLogin(server, { response: forged })).status).toBe(422);

    const response = await authenticator.logIn(options);

    expect((await sendLogin(server, { response })).status).toBe(410);
  });

  test("takes at most five minutes", async () => {
    const { server, authenticator } = await withPasskey();
    const response = await authenticator.logIn(await loginOptions(server));
    server.passTime(5 * MINUTE);

    expect((await sendLogin(server, { response })).status).toBe(410);
  });

  test("refuses a challenge for adding a passkey, and the other way round", async () => {
    const { server, ada, authenticator } = await withPasskey();
    const toAdd = await registrationOptions(server, ada);
    const toLogIn = await loginOptions(server);

    const response = await authenticator.logIn({ ...toAdd, rpId: "akle.example" });
    expect((await sendLogin(server, { response })).status).toBe(410);
    const another = await softwareAuthenticator(TEST_SITE);
    const registration = await another.register({ ...toAdd, challenge: toLogIn.challenge });
    expect((await addPasskey(server, ada, registration)).status).toBe(410);
  });

  const FORGERIES: [string, Tampering][] = [
    ["signed on another origin", { origin: "https://evil.example" }],
    ["for another relying party", { rpId: "evil.example" }],
    ["made as a registration", { type: "webauthn.create" }],
    ["naming another account", { userHandle: Buffer.from("someone").toString("base64url") }],
    ["naming no account", { userHandle: undefined }],
  ];
  test.each(FORGERIES)("refuses a response %s", async (_, tampering) => {
    const { server, logIn } = await withPasskey();

    const response = await logIn(tampering);

    expect(response.status).toBe(422);
    expect(response.headers.has("Set-Cookie")).toBe(false);
    expect(sessionCount(server)).toBe(1);
  });

  test("refuses another key's signature under the passkey's ID", async () => {
    const { server, ada, authenticator } = await withPasskey();
    const thief = await softwareAuthenticator(TEST_SITE);
    await thief.register(await registrationOptions(server, ada));
    const signed = await thief.logIn(await loginOptions(server));

    const response = { ...signed, id: authenticator.id, rawId: authenticator.id };

    expect((await sendLogin(server, { response })).status).toBe(422);
  });

  test("refuses a signature over something else", async () => {
    const { server, authenticator } = await withPasskey();
    const signed = await authenticator.logIn(await loginOptions(server));
    const { signature } = (await authenticator.logIn(await loginOptions(server))).response as {
      signature: string;
    };

    const response = { ...signed, response: { ...signed.response, signature } };

    expect((await sendLogin(server, { response })).status).toBe(422);
  });

  test("refuses a passkey that was removed", async () => {
    const { server, ada, authenticator, logIn } = await withPasskey();
    savePasskey(server, ada, "another");
    await server.send("DELETE", `/api/account/passkeys/${authenticator.id}`, {
      headers: ada.accountHeaders,
    });

    expect((await logIn()).status).toBe(422);
  });

  test("refuses a counter that didn't go up, as from a copied authenticator", async () => {
    const { logIn } = await withPasskey();

    expect((await logIn({ counter: 5 })).status).toBe(200);
    expect((await logIn({ counter: 5 })).status).toBe(422);
    expect((await logIn({ counter: 6 })).status).toBe(200);
  });

  test("notes when the passkey was last used", async () => {
    const { server, logIn } = await withPasskey();
    server.passTime(MINUTE);
    await logIn();

    const { last_used_at } = server.sqlite
      .query<{ last_used_at: number }, []>("SELECT last_used_at FROM passkeys")
      .get()!;

    expect(last_used_at).toBe(DEC_20 + MINUTE);
  });

  test("confirms the account asked for, and signs in to no other", async () => {
    const { server, ada, logIn } = await withPasskey();
    const bo = await server.signIn("Bo");

    const wrong = await logIn({}, { confirmAccount: bo.id }, { Cookie: bo.cookie });
    expect(wrong.status).toBe(409);
    expect(wrong.headers.has("Set-Cookie")).toBe(false);
    expect(sessionCount(server)).toBe(2);
    expect(await signedInAs(await logIn({}, { confirmAccount: ada.id }))).toMatchObject({
      id: ada.id,
    });
  });

  test("works from a device whose player was merged into an account", async () => {
    const { server, ada, logIn } = await withPasskey();
    server.sqlite.run("INSERT INTO claimed_players VALUES (?, ?)", [PLAYER_HASH, ada.id]);

    expect((await logIn({}, {}, { [PLAYER_ID_HEADER]: PLAYER_ID })).status).toBe(200);
  });

  test("refuses a body that isn't a passkey response", async () => {
    const { server } = await withPasskey();
    const { challenge } = await loginOptions(server);
    const clientDataJSON = Buffer.from(JSON.stringify({ challenge })).toString("base64url");

    for (const body of [{}, { response: [] }, { response: {}, confirmAccount: 1 }]) {
      expect((await sendLogin(server, body)).status).toBe(400);
    }
    for (const response of [{}, { id: 1, response: { clientDataJSON } }]) {
      expect((await sendLogin(server, { response })).status).toBe(422);
    }
    const tooLarge = { response: { id: "x".repeat(16 * 1024) } };
    expect((await sendLogin(server, tooLarge)).status).toBe(413);
  });
});

describe("the challenges open at once", () => {
  const fill = ({ sqlite }: Server, expiresAt: number) =>
    sqlite.run(
      `WITH RECURSIVE numbers (n) AS (SELECT 1 UNION ALL SELECT n + 1 FROM numbers WHERE n < 10000)
       INSERT INTO passkey_challenges SELECT 'open-' || n, NULL, ? FROM numbers`,
      [expiresAt],
    );

  test("are at most 10,000 for logins, which stops no signed-in player", async () => {
    const server = api();
    const ada = await server.signIn();
    savePasskey(server, ada, "adas");
    fill(server, DEC_20 + MINUTE);

    expect((await requestLoginOptions(server)).status).toBe(503);
    const authenticator = await softwareAuthenticator(TEST_SITE);
    const response = await authenticator.register(await registrationOptions(server, ada));
    expect((await addPasskey(server, ada, response)).status).toBe(201);
  });

  test("make room as they run out", async () => {
    const { server } = await withPasskey();
    fill(server, DEC_20 + MINUTE);
    server.passTime(MINUTE);

    expect((await requestLoginOptions(server)).status).toBe(200);
  });

  test("are at most 60 an hour for one IP address", async () => {
    const { server } = await withPasskey();
    const from = { "CF-Connecting-IP": "203.0.113.60" };
    for (let count = 0; count < 60; count++) {
      expect((await requestLoginOptions(server, from)).status).toBe(200);
    }

    const response = await requestLoginOptions(server, from);

    expect(response.status).toBe(429);
    expect(response.headers.get("Retry-After")).toBe("3600");
  });
});
