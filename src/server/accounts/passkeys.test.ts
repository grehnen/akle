import { describe, expect, test } from "bun:test";
import { softwareAuthenticator, type Tampering } from "../../testSupport/softwareAuthenticator";
import { api, type SignedInDevice, TEST_SITE } from "../testApi";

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
