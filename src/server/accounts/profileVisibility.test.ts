import { describe, expect, test } from "bun:test";
import { PROFILE_ITEMS, VISIBILITIES } from "../../api/accountContract";
import { api, DEC_20, type SignedInDevice, testEnv } from "../testApi";

type Server = ReturnType<typeof api>;

const DAY = 24 * 60 * 60 * 1000;
const FRIENDS = { streak: "friends", statistics: "friends", recentTrips: "friends" };
const NOBODY = { streak: "nobody", statistics: "nobody", recentTrips: "nobody" };

/** Ada, whose account is from before profiles, beside Bo, who has answered. */
async function notAsked() {
  const server = api();
  const ada = await server.signIn("Ada");
  const bo = await server.signIn("Bo");
  server.sqlite.run("DELETE FROM profile_visibility WHERE account_id = ?", [ada.id]);
  return { server, ada, bo };
}

const answer = ({ send }: Server, { accountHeaders }: SignedInDevice, body: unknown) =>
  send("POST", "/api/account/profile", { headers: accountHeaders, body: JSON.stringify(body) });

const choose = (
  { send }: Server,
  { accountHeaders }: SignedInDevice,
  item: string,
  body: unknown,
) =>
  send("PUT", `/api/account/profile/${item}`, {
    headers: accountHeaders,
    body: JSON.stringify(body),
  });

const profileOf = async ({ get }: Server, { cookie }: SignedInDevice) =>
  (await (await get("/api/account", { Cookie: cookie })).json()).profile as unknown;

const rowsOf = ({ sqlite }: Server, { id }: SignedInDevice) =>
  sqlite
    .query<{ answered_at: number }, [string]>(
      "SELECT * FROM profile_visibility WHERE account_id = ?",
    )
    .all(id);

describe("POST /api/account/profile", () => {
  test.each([
    [true, FRIENDS],
    [false, NOBODY],
  ])("answers the question with %p, for this account only", async (show, expected) => {
    const { server, ada, bo } = await notAsked();
    expect(await profileOf(server, ada)).toBeNull();
    server.passTime(DAY);

    const response = await answer(server, ada, { show });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(expected);
    expect(await profileOf(server, ada)).toEqual(expected);
    expect(rowsOf(server, ada)).toMatchObject([{ answered_at: DEC_20 + DAY }]);
    expect(await profileOf(server, bo)).toEqual(FRIENDS);
  });

  test.each([
    [true, FRIENDS],
    [false, NOBODY],
  ])("keeps the first answer, %p, when another device answers otherwise", async (show, first) => {
    const { server, ada } = await notAsked();
    await answer(server, ada, { show });
    server.passTime(DAY);

    const second = await answer(server, await server.signIn("Ada"), { show: !show });

    expect(second.status).toBe(200);
    expect(await second.json()).toEqual(first);
    expect(await profileOf(server, ada)).toEqual(first);
    expect(rowsOf(server, ada)).toMatchObject([{ answered_at: DEC_20 }]);
  });

  test("gives two devices that answer at once the same choices", async () => {
    const { server, ada } = await notAsked();

    const responses = await Promise.all([
      answer(server, ada, { show: true }),
      answer(server, ada, { show: false }),
    ]);

    const [one, other] = await Promise.all(responses.map((response) => response.json()));
    expect(one).toEqual(other);
    expect(await profileOf(server, ada)).toEqual(one);
  });

  test.each([{}, { show: "true" }, { show: null }, { show: 1 }])(
    "refuses the body %j",
    async (body) => {
      const { server, ada } = await notAsked();

      expect((await answer(server, ada, body)).status).toBe(400);
      expect(await profileOf(server, ada)).toBeNull();
    },
  );
});

describe("PUT /api/account/profile/<item>", () => {
  test.each(PROFILE_ITEMS.flatMap((item) => VISIBILITIES.map((level) => [item, level] as const)))(
    "sets %s to %s and leaves the rest alone",
    async (item, visibility) => {
      const server = api();
      const ada = await server.signIn("Ada");
      const bo = await server.signIn("Bo");

      const response = await choose(server, ada, item, { visibility });

      expect(response.status).toBe(200);
      const expected = { ...FRIENDS, [item]: visibility };
      expect(await response.json()).toEqual(expected);
      expect(await profileOf(server, ada)).toEqual(expected);
      expect(await profileOf(server, bo)).toEqual(FRIENDS);
    },
  );

  test("doesn't open again what another device closed", async () => {
    const server = api();
    const phone = await server.signIn("Ada");
    const laptop = await server.signIn("Ada");
    await choose(server, phone, "streak", { visibility: "nobody" });

    const response = await choose(server, laptop, "recentTrips", { visibility: "anyone" });

    expect(await response.json()).toEqual({
      streak: "nobody",
      statistics: "friends",
      recentTrips: "anyone",
    });
  });

  test("is a 409 before the question is answered, and answers nothing", async () => {
    const { server, ada } = await notAsked();

    expect((await choose(server, ada, "streak", { visibility: "anyone" })).status).toBe(409);
    expect(await profileOf(server, ada)).toBeNull();
  });

  test.each([{}, { visibility: "everyone" }, { visibility: null }, { visibility: ["anyone"] }])(
    "refuses the body %j",
    async (body) => {
      const server = api();
      const ada = await server.signIn("Ada");

      expect((await choose(server, ada, "streak", body)).status).toBe(400);
      expect(await profileOf(server, ada)).toEqual(FRIENDS);
    },
  );

  test.each(["friends", "recent_trips", "Streak", "account_id", ""])(
    "knows no item %p",
    async (item) => {
      const server = api();
      const ada = await server.signIn("Ada");

      expect((await choose(server, ada, item, { visibility: "anyone" })).status).toBe(404);
    },
  );
});

test.each([
  ["POST", "/api/account/profile", { show: true }],
  ["PUT", "/api/account/profile/streak", { visibility: "anyone" }],
] as const)("%s %s is refused from another site and signed out", async (method, path, body) => {
  const { server, ada } = await notAsked();
  const from = (headers: Record<string, string>) =>
    server.send(method, path, { headers, body: JSON.stringify(body) });

  expect((await from({ ...ada.accountHeaders, Origin: "https://evil.example" })).status).toBe(403);
  expect((await from({ Origin: ada.accountHeaders.Origin! })).status).toBe(401);
  expect(await profileOf(server, ada)).toBeNull();
});

describe("the choices go with the account", () => {
  test("when it is deleted", async () => {
    const server = api();
    const ada = await server.signIn("Ada");
    const bo = await server.signIn("Bo");

    await server.send("DELETE", "/api/account", { headers: ada.accountHeaders });

    expect(rowsOf(server, ada)).toEqual([]);
    expect(rowsOf(server, bo)).toHaveLength(1);
  });

  test("when it expires", async () => {
    const server = api();
    const ada = await server.signIn("Ada");
    const run = (scheduledTime: number) =>
      server.worker.scheduled({ scheduledTime }, testEnv(server.d1));

    await run(DEC_20 + 700 * DAY);
    expect(rowsOf(server, ada)).toHaveLength(1);
    await run(DEC_20 + 735 * DAY);
    expect(rowsOf(server, ada)).toEqual([]);
  });
});
