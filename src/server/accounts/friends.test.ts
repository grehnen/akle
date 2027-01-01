import { describe, expect, test } from "bun:test";
import {
  ACCOUNT_HEADER,
  type FriendInvite,
  type FriendsResponse,
  MAX_FRIENDS,
  MAX_WAITING_REQUESTS,
} from "../../api/accountContract";
import { api, DEC_20, type SignedInDevice, TEST_SITE, testEnv } from "../testApi";

const DAY = 24 * 60 * 60 * 1000;
type Server = ReturnType<typeof api>;

const friendsOf = async ({ get }: Server, { cookie }: SignedInDevice) =>
  (await (await get("/api/friends", { Cookie: cookie })).json()) as FriendsResponse;

const send = (server: Server, method: string, path: string, device: SignedInDevice, body = "") =>
  server.send(method, path, { headers: device.accountHeaders, ...(body && { body }) });

const ask = (server: Server, from: SignedInDevice, username: unknown) =>
  send(server, "POST", "/api/friends/requests", from, JSON.stringify({ username }));

/** The ID `device` knows that player by, from any of its lists. */
async function idOf(server: Server, device: SignedInDevice, username: string) {
  const { friends, incoming, outgoing } = await friendsOf(server, device);
  return [...friends, ...incoming, ...outgoing].find((each) => each.username === username)!.id;
}

const onRequest = async (
  server: Server,
  method: "PUT" | "DELETE",
  device: SignedInDevice,
  username: string,
) => send(server, method, `/api/friends/requests/${await idOf(server, device, username)}`, device);

const unfriend = async (server: Server, device: SignedInDevice, username: string) =>
  send(server, "DELETE", `/api/friends/${await idOf(server, device, username)}`, device);

const takeRequests = (server: Server, device: SignedInDevice, acceptsFriendRequests: unknown) =>
  send(
    server,
    "PUT",
    "/api/account/friend-requests",
    device,
    JSON.stringify({ acceptsFriendRequests }),
  );

const takesRequests = async ({ get }: Server, { cookie }: SignedInDevice) =>
  (await (await get("/api/account", { Cookie: cookie })).json()).acceptsFriendRequests as unknown;

const names = (list: { username: string }[]) => list.map(({ username }) => username);

/** Who is in each of a player's lists, by name. */
async function lists(server: Server, device: SignedInDevice) {
  const { friends, incoming, outgoing } = await friendsOf(server, device);
  return { friends: names(friends), incoming: names(incoming), outgoing: names(outgoing) };
}

const NOBODY = { friends: [], incoming: [], outgoing: [] };

async function players(server: Server) {
  return {
    ada: await server.signIn("Ada"),
    bo: await server.signIn("Bo"),
    cy: await server.signIn("Cy"),
  };
}

/** Makes `count` new accounts, and gives their IDs. */
function crowd({ sqlite }: Server, count: number, prefix = "crowd"): string[] {
  return Array.from({ length: count }, (_, index) => {
    const id = `${prefix}${index}`;
    sqlite.run("INSERT INTO players VALUES (?1, '2026-12-20', '2026-12-20', ?1)", [id]);
    sqlite.run("INSERT INTO accounts VALUES (?1, ?1, ?1, ?1, '2026-12-20', 0, ?2, 1)", [
      id,
      DEC_20,
    ]);
    return id;
  });
}

function befriendCrowd(server: Server, { id }: SignedInDevice, count: number) {
  for (const friend of crowd(server, count, `friend-of-${id}`)) {
    server.sqlite.run("INSERT INTO friendships VALUES (?1, ?2, 1), (?2, ?1, 1)", [id, friend]);
  }
}

describe("a friend request", () => {
  test("shows for both, and makes nobody friends until it is accepted", async () => {
    const server = api();
    const { ada, bo } = await players(server);

    const response = await ask(server, ada, "Bo");

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ status: "requested" });
    expect(await friendsOf(server, ada)).toEqual({
      friends: [],
      incoming: [],
      outgoing: [{ id: expect.any(String), username: "Bo", sentAt: DEC_20 }],
      invite: null,
    });
    expect(await friendsOf(server, bo)).toEqual({
      friends: [],
      incoming: [{ id: expect.any(String), username: "Ada", sentAt: DEC_20 }],
      outgoing: [],
      invite: null,
    });

    server.passTime(1000);
    expect((await onRequest(server, "PUT", bo, "Ada")).status).toBe(204);

    expect(await friendsOf(server, ada)).toEqual({
      friends: [{ id: expect.any(String), username: "Bo", since: DEC_20 + 1000 }],
      incoming: [],
      outgoing: [],
      invite: null,
    });
    expect(await lists(server, bo)).toEqual({ ...NOBODY, friends: ["Ada"] });
  });

  test("finds the player by any spelling of the username", async () => {
    const server = api();
    const { ada } = await players(server);
    await server.signIn("Snabb Älg");

    expect((await ask(server, ada, "snabb-älg")).status).toBe(200);
    expect((await lists(server, ada)).outgoing).toEqual(["Snabb Älg"]);
  });

  test.each([
    ["Ada", 400],
    ["ADA", 400],
    [7, 400],
    [undefined, 400],
    ["Nobody", 404],
    ["--", 404],
    ["a".repeat(1100), 413],
  ])("to %p is refused with %d", async (username, expected) => {
    const server = api();
    const { ada } = await players(server);
    expect((await ask(server, ada, username)).status).toBe(expected);
    expect(await lists(server, ada)).toEqual(NOBODY);
  });

  test("sent again stays the one request it was", async () => {
    const server = api();
    const { ada, bo } = await players(server);
    await ask(server, ada, "Bo");
    server.passTime(1000);

    expect(await (await ask(server, ada, "Bo")).json()).toEqual({ status: "requested" });

    expect((await friendsOf(server, bo)).incoming).toMatchObject([{ sentAt: DEC_20 }]);
  });

  test("to someone who has asked already makes the two friends", async () => {
    const server = api();
    const { ada, bo } = await players(server);
    await ask(server, ada, "Bo");

    expect(await (await ask(server, bo, "Ada")).json()).toEqual({ status: "friends" });

    for (const [device, friend] of [
      [ada, "Bo"],
      [bo, "Ada"],
    ] as const) {
      expect(await lists(server, device)).toEqual({ ...NOBODY, friends: [friend] });
      expect(await (await ask(server, device, friend)).json()).toEqual({ status: "friends" });
    }
  });

  test("sent by both at once makes them friends, once", async () => {
    const server = api();
    const { ada, bo } = await players(server);

    await Promise.all([
      ask(server, ada, "Bo"),
      ask(server, bo, "Ada"),
      ask(server, ada, "Bo"),
      ask(server, bo, "Ada"),
    ]);

    expect(await lists(server, ada)).toEqual({ ...NOBODY, friends: ["Bo"] });
    expect(await lists(server, bo)).toEqual({ ...NOBODY, friends: ["Ada"] });
  });

  test("can be taken back, and then not accepted", async () => {
    const server = api();
    const { ada, bo } = await players(server);
    await ask(server, ada, "Bo");
    const adaToBo = await idOf(server, bo, "Ada");

    expect((await onRequest(server, "DELETE", ada, "Bo")).status).toBe(204);

    expect(await lists(server, ada)).toEqual(NOBODY);
    expect(await lists(server, bo)).toEqual(NOBODY);
    const late = await send(server, "PUT", `/api/friends/requests/${adaToBo}`, bo);
    expect(late.status).toBe(404);
    expect(await lists(server, ada)).toEqual(NOBODY);
  });

  test("can't be accepted by the one who sent it, or by anyone else", async () => {
    const server = api();
    const { ada, bo, cy } = await players(server);
    await ask(server, ada, "Bo");
    const ids = [await idOf(server, ada, "Bo"), await idOf(server, bo, "Ada"), ada.id, bo.id];

    for (const device of [ada, cy]) {
      for (const id of ids) {
        const response = await send(server, "PUT", `/api/friends/requests/${id}`, device);
        expect(response.status).toBe(404);
      }
    }
    expect((await lists(server, bo)).friends).toEqual([]);
  });

  test("accepted twice is accepted", async () => {
    const server = api();
    const { ada, bo } = await players(server);
    await ask(server, ada, "Bo");
    const path = `/api/friends/requests/${await idOf(server, bo, "Ada")}`;

    const responses = [await send(server, "PUT", path, bo), await send(server, "PUT", path, bo)];

    expect(responses.map(({ status }) => status)).toEqual([204, 204]);
  });
});

describe("a declined request", () => {
  /** Everything a sender can observe while asking, taking back and asking again, over and over. */
  async function senderSees(declined: boolean, turnedOff = false) {
    const server = api();
    const { ada, bo, cy } = await players(server);
    await ask(server, ada, "Cy");
    server.passTime(1000);
    const seen: unknown[] = [];
    const look = async (response?: Response) => {
      server.passTime(1000);
      const { outgoing, ...rest } = await friendsOf(server, ada);
      const known = outgoing.map(({ id, ...sent }) => ({ ...sent, sameId: id === first }));
      const exported = await server.get("/api/account/export", { Cookie: ada.cookie });
      const { friendRequests } = (await exported.json()) as Record<string, unknown>;
      const answer = response && [response.status, await response.text(), [...response.headers]];
      seen.push({ ...rest, known, friendRequests, answer });
    };
    await ask(server, ada, "Bo");
    const first = await idOf(server, ada, "Bo");
    if (declined) await onRequest(server, "DELETE", bo, "Ada");
    if (turnedOff) await takeRequests(server, bo, false);
    await look();
    await look(await ask(server, ada, "Bo"));
    for (let round = 0; round < 2; round++) {
      await look(await send(server, "DELETE", `/api/friends/requests/${first}`, ada));
      await look(await send(server, "DELETE", `/api/friends/requests/${first}`, ada));
      await look(await send(server, "PUT", `/api/friends/requests/${first}`, ada));
      await look(await ask(server, ada, "Bo"));
    }
    return { server, ada, bo, cy, seen };
  }

  test("looks to its sender just like one still waiting", async () => {
    const waiting = await senderSees(false);
    const declined = await senderSees(true);

    expect(declined.seen).toEqual(waiting.seen);
    expect((await lists(waiting.server, waiting.bo)).incoming).toEqual(["Ada"]);
    expect(await lists(declined.server, declined.bo)).toEqual(NOBODY);
  });

  test("looks the same as one waiting once the receiver takes no requests either", async () => {
    const waiting = await senderSees(false, true);
    const declined = await senderSees(true, true);

    expect(declined.seen).toEqual(waiting.seen);
    // Asked again it still waits; taken back first, it is a new one.
    const statuses = waiting.seen.map((each) => (each as { answer?: [number] }).answer?.[0]);
    expect(statuses.slice(0, 6)).toEqual([undefined, 200, 204, 204, 404, 403]);
    expect(await lists(waiting.server, waiting.bo)).toEqual(NOBODY);
    expect(await lists(declined.server, declined.bo)).toEqual(NOBODY);
  });

  test("counts towards the sender's limit like one still waiting, until taken back", async () => {
    for (const declined of [false, true]) {
      const server = api();
      const { ada, bo } = await players(server);
      const others = crowd(server, MAX_WAITING_REQUESTS);
      await ask(server, ada, "Bo");
      if (declined) await onRequest(server, "DELETE", bo, "Ada");
      for (const name of others.slice(1)) expect((await ask(server, ada, name)).status).toBe(200);

      expect((await ask(server, ada, others[0]!)).status).toBe(409);
      expect((await ask(server, ada, "Bo")).status).toBe(200);
      await onRequest(server, "DELETE", ada, "Bo");
      expect((await ask(server, ada, others[0]!)).status).toBe(200);
      expect((await ask(server, ada, "Bo")).status).toBe(409);
    }
  });

  test("can no longer be accepted, but the one who declined can ask instead", async () => {
    const server = api();
    const { ada, bo } = await players(server);
    await ask(server, ada, "Bo");
    const id = await idOf(server, bo, "Ada");
    await send(server, "DELETE", `/api/friends/requests/${id}`, bo);

    expect((await send(server, "PUT", `/api/friends/requests/${id}`, bo)).status).toBe(404);
    // Ada still sees her request as waiting, so she has already said yes.
    expect(await (await ask(server, bo, "Ada")).json()).toEqual({ status: "friends" });
    expect(await lists(server, ada)).toEqual({ ...NOBODY, friends: ["Bo"] });
  });

  test("taken back is no yes any more: the one who declined has to be accepted", async () => {
    const server = api();
    const { ada, bo } = await players(server);
    await ask(server, ada, "Bo");
    await onRequest(server, "DELETE", bo, "Ada");
    await onRequest(server, "DELETE", ada, "Bo");

    expect(await (await ask(server, bo, "Ada")).json()).toEqual({ status: "requested" });

    expect(await lists(server, bo)).toEqual({ ...NOBODY, outgoing: ["Ada"] });
    expect(await lists(server, ada)).toEqual({ ...NOBODY, incoming: ["Bo"] });
    expect(await (await ask(server, ada, "Bo")).json()).toEqual({ status: "friends" });
  });
});

describe("PUT /api/account/friend-requests", () => {
  test("turns requests off and on for this account only, as every device then sees", async () => {
    const server = api();
    const { ada, bo } = await players(server);
    const laptop = await server.signIn("Ada");
    expect(await takesRequests(server, ada)).toBe(true);

    for (const accepts of [false, false, true]) {
      const response = await takeRequests(server, ada, accepts);
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ acceptsFriendRequests: accepts });
      expect(await takesRequests(server, laptop)).toBe(accepts);
      expect(await takesRequests(server, bo)).toBe(true);
    }
  });

  test.each([undefined, null, 0, "false"])("refuses %p", async (accepts) => {
    const server = api();
    const { ada } = await players(server);

    expect((await takeRequests(server, ada, accepts)).status).toBe(400);
    expect(await takesRequests(server, ada)).toBe(true);
  });
});

describe("with requests turned off", () => {
  /** Ada takes no requests. */
  async function turnedOff() {
    const server = api();
    const all = await players(server);
    await takeRequests(server, all.ada, false);
    return { server, ...all };
  }

  test("a new request is refused and reaches nobody, until they are on again", async () => {
    const { server, ada, bo } = await turnedOff();

    const response = await ask(server, bo, "ada");

    expect([response.status, await response.text()]).toEqual([403, ""]);
    expect(await lists(server, ada)).toEqual(NOBODY);
    expect(await lists(server, bo)).toEqual(NOBODY);
    expect(server.sqlite.query("SELECT * FROM friend_requests").all()).toEqual([]);

    await takeRequests(server, ada, true);
    expect((await ask(server, bo, "Ada")).status).toBe(200);
    expect((await lists(server, ada)).incoming).toEqual(["Bo"]);
  });

  test("also when they are turned off just as the request is being stored", async () => {
    const server = api();
    const { ada, bo } = await players(server);
    const batch = server.d1.batch.bind(server.d1);
    server.d1.batch = (statements) => {
      server.sqlite.run("UPDATE accounts SET accepts_friend_requests = 0 WHERE id = ?", [ada.id]);
      return batch(statements);
    };

    expect((await ask(server, bo, "Ada")).status).toBe(403);
    expect(await lists(server, ada)).toEqual(NOBODY);
  });

  test("someone at the limit for requests is told that they are off", async () => {
    const { server, bo } = await turnedOff();
    for (const name of crowd(server, MAX_WAITING_REQUESTS)) await ask(server, bo, name);

    expect((await ask(server, bo, "Ada")).status).toBe(403);
  });

  test("one already waiting stays, and can be accepted or declined", async () => {
    for (const method of ["PUT", "DELETE"] as const) {
      const server = api();
      const { ada, bo } = await players(server);
      await ask(server, bo, "Ada");
      await takeRequests(server, ada, false);

      expect(await (await ask(server, bo, "Ada")).json()).toEqual({ status: "requested" });
      expect((await lists(server, ada)).incoming).toEqual(["Bo"]);
      expect((await onRequest(server, method, ada, "Bo")).status).toBe(204);

      expect((await lists(server, ada)).friends).toEqual(method === "PUT" ? ["Bo"] : []);
    }
  });

  test("they can still ask others, who become friends by accepting or asking back", async () => {
    const { server, ada, bo, cy } = await turnedOff();
    expect(await (await ask(server, ada, "Bo")).json()).toEqual({ status: "requested" });
    expect(await (await ask(server, ada, "Cy")).json()).toEqual({ status: "requested" });

    expect((await onRequest(server, "PUT", bo, "Ada")).status).toBe(204);
    server.passTime(1000);
    expect(await (await ask(server, cy, "Ada")).json()).toEqual({ status: "friends" });

    expect(await lists(server, ada)).toEqual({ ...NOBODY, friends: ["Bo", "Cy"] });
  });

  test("someone who declined their request can still say yes by asking", async () => {
    const { server, ada, bo } = await turnedOff();
    await ask(server, ada, "Bo");
    await onRequest(server, "DELETE", bo, "Ada");

    expect(await (await ask(server, bo, "Ada")).json()).toEqual({ status: "friends" });
  });

  test("a full list of friends is still what stops someone they asked", async () => {
    const { server, ada, bo } = await turnedOff();
    await ask(server, ada, "Bo");
    befriendCrowd(server, bo, MAX_FRIENDS);

    expect((await ask(server, bo, "Ada")).status).toBe(409);
  });

  test("their invite link still makes friends at once", async () => {
    const { server, ada, bo } = await turnedOff();

    expect((await follow(server, bo, await invite(server, ada))).status).toBe(200);

    expect((await lists(server, ada)).friends).toEqual(["Bo"]);
  });

  test("a friend asking is still a friend", async () => {
    const { server, ada, bo } = await turnedOff();
    await follow(server, bo, await invite(server, ada));

    expect(await (await ask(server, bo, "Ada")).json()).toEqual({ status: "friends" });
  });
});

describe("ending a friendship", () => {
  async function friends(server: Server) {
    const all = await players(server);
    await ask(server, all.ada, "Bo");
    await onRequest(server, "PUT", all.bo, "Ada");
    return all;
  }

  test("ends it for both, whoever does it", async () => {
    for (const ender of ["Ada", "Bo"]) {
      const server = api();
      const { ada, bo } = await friends(server);
      const [by, other] = ender === "Ada" ? [ada, "Bo"] : [bo, "Ada"];

      expect((await unfriend(server, by, other)).status).toBe(204);

      expect(await lists(server, ada)).toEqual(NOBODY);
      expect(await lists(server, bo)).toEqual(NOBODY);
    }
  });

  test("lets either ask again, and the other decide", async () => {
    const server = api();
    const { ada, bo } = await friends(server);
    await unfriend(server, ada, "Bo");

    expect(await (await ask(server, bo, "Ada")).json()).toEqual({ status: "requested" });

    expect(await lists(server, ada)).toEqual({ ...NOBODY, incoming: ["Bo"] });
  });

  test("is only for the two themselves", async () => {
    const server = api();
    const { ada, bo, cy } = await friends(server);
    const ids = [await idOf(server, ada, "Bo"), await idOf(server, bo, "Ada")];

    for (const id of ids) {
      expect((await send(server, "DELETE", `/api/friends/${id}`, cy)).status).toBe(204);
    }

    expect((await lists(server, ada)).friends).toEqual(["Bo"]);
  });
});

describe("the limits", () => {
  test("on requests waiting holds when they are sent at once", async () => {
    const server = api();
    const { ada } = await players(server);
    const others = crowd(server, MAX_WAITING_REQUESTS + 5);

    const responses = await Promise.all(others.map((name) => ask(server, ada, name)));

    expect(responses.filter(({ status }) => status === 409)).toHaveLength(5);
    expect((await lists(server, ada)).outgoing).toHaveLength(MAX_WAITING_REQUESTS);
  });

  test("on friends holds for both, also when two accept at once", async () => {
    const server = api();
    const { ada, bo, cy } = await players(server);
    befriendCrowd(server, ada, MAX_FRIENDS - 1);
    await ask(server, ada, "Bo");
    await ask(server, ada, "Cy");

    const responses = await Promise.all([
      onRequest(server, "PUT", bo, "Ada"),
      onRequest(server, "PUT", cy, "Ada"),
    ]);

    expect(responses.map(({ status }) => status).sort()).toEqual([204, 409]);
    const own = await lists(server, ada);
    expect(own.friends).toHaveLength(MAX_FRIENDS);
    expect(own.outgoing).toHaveLength(1);
    const theirs = [await lists(server, bo), await lists(server, cy)];
    expect(theirs.flatMap(({ friends }) => friends)).toEqual(["Ada"]);
    expect(theirs.flatMap(({ incoming }) => incoming)).toEqual(["Ada"]);
  });

  test("on friends stops asking and accepting until one is removed", async () => {
    const server = api();
    const { ada, bo } = await players(server);
    await ask(server, bo, "Ada");
    befriendCrowd(server, ada, MAX_FRIENDS);

    expect((await ask(server, ada, "Cy")).status).toBe(409);
    expect((await ask(server, ada, "Bo")).status).toBe(409);
    expect((await onRequest(server, "PUT", ada, "Bo")).status).toBe(409);
    expect(await lists(server, ada)).toMatchObject({ incoming: ["Bo"], outgoing: [] });

    await unfriend(server, ada, `friend-of-${ada.id}0`);
    expect((await onRequest(server, "PUT", ada, "Bo")).status).toBe(204);
  });
});

/** Makes a new invite link, and gives its token. */
async function invite(server: Server, device: SignedInDevice) {
  const response = await send(server, "POST", "/api/friends/invite", device);
  return ((await response.json()) as FriendInvite).token;
}

const follow = (server: Server, device: SignedInDevice, token: string) =>
  send(server, "POST", `/api/invites/${token}/accept`, device);

const isOpen = async ({ get }: Server, token: string) =>
  (await get(`/api/invites/${token}`)).status === 200;

describe("an invite link", () => {
  test("is shown to its maker for seven days, and tells anyone with it who made it", async () => {
    const server = api();
    const { ada } = await players(server);

    const made = await send(server, "POST", "/api/friends/invite", ada);

    expect(made.status).toBe(201);
    const link = (await made.json()) as FriendInvite;
    // 128 bits as base64url.
    expect(link).toEqual({
      token: expect.stringMatching(/^[\w-]{22}$/),
      expiresAt: DEC_20 + 7 * DAY,
    });
    expect((await friendsOf(server, ada)).invite).toEqual(link);
    const shown = await server.get(`/api/invites/${link.token}`);
    expect(await shown.json()).toEqual({ username: "Ada" });

    server.passTime(7 * DAY - 1);
    expect(await isOpen(server, link.token)).toBe(true);
    server.passTime(1);
    expect(await isOpen(server, link.token)).toBe(false);
    expect((await friendsOf(server, ada)).invite).toBeNull();
    expect((await follow(server, await server.signIn("Bo"), link.token)).status).toBe(404);
  });

  test("makes friends of its maker and everyone who accepts it", async () => {
    const server = api();
    const { ada, bo, cy } = await players(server);
    const token = await invite(server, ada);

    for (const device of [bo, cy, bo]) {
      const response = await follow(server, device, token);
      expect([response.status, await response.json()]).toEqual([200, { username: "Ada" }]);
    }

    expect((await lists(server, ada)).friends.sort()).toEqual(["Bo", "Cy"]);
    expect((await lists(server, bo)).friends).toEqual(["Ada"]);
  });

  test("settles the requests between the two, declined ones too", async () => {
    const server = api();
    const { ada, bo, cy } = await players(server);
    await ask(server, bo, "Ada");
    await onRequest(server, "DELETE", ada, "Bo");
    await ask(server, ada, "Cy");
    const token = await invite(server, ada);

    await follow(server, bo, token);
    await follow(server, cy, token);

    expect(await lists(server, bo)).toEqual({ ...NOBODY, friends: ["Ada"] });
    expect(await lists(server, cy)).toEqual({ ...NOBODY, friends: ["Ada"] });
    expect((await lists(server, ada)).outgoing).toEqual([]);
  });

  test("can't be used by its maker, or once replaced or turned off", async () => {
    const server = api();
    const { ada, bo } = await players(server);
    const first = await invite(server, ada);
    const second = await invite(server, ada);

    expect((await follow(server, ada, second)).status).toBe(400);
    expect([await isOpen(server, first), await isOpen(server, second)]).toEqual([false, true]);

    expect((await send(server, "DELETE", "/api/friends/invite", ada)).status).toBe(204);
    for (const token of [first, second, "x".repeat(22)]) {
      expect(await isOpen(server, token)).toBe(false);
      expect((await follow(server, bo, token)).status).toBe(404);
    }
    expect((await friendsOf(server, ada)).invite).toBeNull();
    expect(await lists(server, bo)).toEqual(NOBODY);
  });

  test("made twice at once leaves one open", async () => {
    const server = api();
    const { ada } = await players(server);

    const tokens = await Promise.all([1, 2, 3].map(() => invite(server, ada)));

    const open = await Promise.all(tokens.map((token) => isOpen(server, token)));
    expect(open.filter(Boolean)).toHaveLength(1);
  });

  test("keeps to both players' limit on friends, also when many accept at once", async () => {
    const server = api();
    const { ada, bo, cy } = await players(server);
    befriendCrowd(server, ada, MAX_FRIENDS - 1);
    const token = await invite(server, ada);

    const responses = await Promise.all([follow(server, bo, token), follow(server, cy, token)]);

    expect(responses.map(({ status }) => status).sort()).toEqual([200, 409]);
    expect((await lists(server, ada)).friends).toHaveLength(MAX_FRIENDS);
    // The full player can't accept another's link either.
    const di = await server.signIn("Di");
    expect((await follow(server, ada, await invite(server, di))).status).toBe(409);
    expect(await lists(server, di)).toEqual(NOBODY);
  });
});

describe("someone turned away can't come back by the invite link they had", () => {
  test("when their request was declined", async () => {
    const server = api();
    const { ada, bo } = await players(server);
    const [adas, bos] = [await invite(server, ada), await invite(server, bo)];
    await ask(server, bo, "Ada");

    await onRequest(server, "DELETE", ada, "Bo");

    expect((await follow(server, bo, adas)).status).toBe(404);
    expect(await lists(server, ada)).toEqual(NOBODY);
    expect((await friendsOf(server, ada)).invite).toBeNull();
    expect(await isOpen(server, bos)).toBe(true);
  });

  test("when they were removed as a friend", async () => {
    const server = api();
    const { ada, bo } = await players(server);
    const [adas, bos] = [await invite(server, ada), await invite(server, bo)];
    await follow(server, bo, adas);

    await unfriend(server, ada, "Bo");

    expect((await follow(server, bo, adas)).status).toBe(404);
    expect(await lists(server, ada)).toEqual(NOBODY);
    expect(await isOpen(server, bos)).toBe(true);
  });

  test("when both end the friendship at once", async () => {
    const server = api();
    const { ada, bo } = await players(server);
    const [adas, bos] = [await invite(server, ada), await invite(server, bo)];
    await follow(server, bo, adas);

    await Promise.all([unfriend(server, ada, "Bo"), unfriend(server, bo, "Ada")]);

    expect([await isOpen(server, adas), await isOpen(server, bos)]).toEqual([false, false]);
  });

  test("while taking back a request, or one accepted, leaves the link open", async () => {
    const server = api();
    const { ada, bo, cy } = await players(server);
    const token = await invite(server, ada);
    await ask(server, ada, "Bo");
    await onRequest(server, "DELETE", ada, "Bo");
    await ask(server, cy, "Ada");
    await onRequest(server, "PUT", ada, "Cy");

    expect(await isOpen(server, token)).toBe(true);
    expect((await follow(server, bo, token)).status).toBe(200);
  });
});

test("no answer about others holds an account's ID, its player's hash or its address's", async () => {
  const server = api();
  const { ada, bo, cy } = await players(server);
  const di = await server.signIn("Di");
  await ask(server, bo, "Ada");
  await onRequest(server, "PUT", ada, "Bo");
  const token = await invite(server, cy);
  const responses = [
    await ask(server, ada, "Cy"),
    await ask(server, di, "Ada"),
    await ask(server, ada, "Bo"),
    await server.get("/api/friends", { Cookie: ada.cookie }),
    await server.get(`/api/invites/${token}`),
    await follow(server, di, token),
    await follow(server, ada, token),
    await server.get("/api/friends", { Cookie: ada.cookie }),
    await server.get("/api/account/export", { Cookie: ada.cookie }),
  ];

  const answers = await Promise.all(
    responses.map(
      async (response) => JSON.stringify([...response.headers]) + (await response.text()),
    ),
  );

  const others = server.sqlite
    .query<{ id: string; player_hash: string; email_hash: string }, [string]>(
      "SELECT id, player_hash, email_hash FROM accounts WHERE id <> ?",
    )
    .all(ada.id);
  expect(others).toHaveLength(3);
  for (const secret of others.flatMap((other) => Object.values(other))) {
    for (const answer of answers) expect(answer).not.toContain(secret);
  }
  // Nor can two players find out that they know the same one by comparing IDs.
  expect(await idOf(server, ada, "Cy")).not.toBe(await idOf(server, di, "Cy"));
});

describe("an account that is gone", () => {
  /** Ada with a friend, a request each way, one she declined, one of hers declined, and a link. */
  async function connected() {
    const server = api();
    const { ada, bo, cy } = await players(server);
    const [di, ed, flo] = [
      await server.signIn("Di"),
      await server.signIn("Ed"),
      await server.signIn("Flo"),
    ];
    await ask(server, ada, "Bo");
    await onRequest(server, "PUT", bo, "Ada");
    await ask(server, ada, "Cy");
    await ask(server, di, "Ada");
    await ask(server, ed, "Ada");
    await onRequest(server, "DELETE", ada, "Ed");
    await ask(server, ada, "Flo");
    await onRequest(server, "DELETE", flo, "Ada");
    const token = await invite(server, ada);
    return { server, ada, others: [bo, cy, di, ed, flo], token };
  }

  async function expectNoTrace(server: Server, others: SignedInDevice[], token: string) {
    for (const other of others) expect(await lists(server, other)).toEqual(NOBODY);
    expect(await isOpen(server, token)).toBe(false);
    for (const table of ["friendships", "friend_requests", "friend_invites"]) {
      expect(server.sqlite.query(`SELECT * FROM ${table}`).all()).toEqual([]);
    }
  }

  test("by deletion takes its friendships, requests and link with it", async () => {
    const { server, ada, others, token } = await connected();

    expect((await send(server, "DELETE", "/api/account", ada)).status).toBe(204);

    await expectNoTrace(server, others, token);
  });

  test("by expiry does too", async () => {
    const { server, ada, others, token } = await connected();
    server.sqlite.run("UPDATE players SET last_seen = '2024-12-19' WHERE id_hash = ?", [
      ada.playerHash,
    ]);

    await server.worker.scheduled({ scheduledTime: DEC_20 }, testEnv(server.d1));

    await expectNoTrace(server, others, token);
  });
});

test("every friends route but reading a link needs the session, from this site", async () => {
  const server = api();
  const { ada, bo } = await players(server);
  const id = "0".repeat(64);
  for (const [method, path] of [
    ["GET", "/api/friends"],
    ["POST", "/api/friends/requests"],
    ["PUT", `/api/friends/requests/${id}`],
    ["DELETE", `/api/friends/requests/${id}`],
    ["DELETE", `/api/friends/${id}`],
    ["POST", "/api/friends/invite"],
    ["DELETE", "/api/friends/invite"],
    ["POST", `/api/invites/${"x".repeat(22)}/accept`],
  ] as const) {
    const signedOut = await server.send(method, path, { headers: { Origin: TEST_SITE } });
    const mismatched = await server.send(method, path, {
      headers: { ...ada.accountHeaders, [ACCOUNT_HEADER]: bo.id },
    });
    expect([path, signedOut.status, mismatched.status]).toEqual([path, 401, 401]);
    if (method === "GET") continue;
    const elsewhere = await server.send(method, path, {
      headers: { ...ada.accountHeaders, Origin: "https://evil.example" },
    });
    expect([path, elsewhere.status]).toEqual([path, 403]);
  }
});
