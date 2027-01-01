import { beforeEach, describe, expect, test } from "bun:test";
import {
  ACCOUNT_HEADER,
  type FriendsResponse,
  PROFILE_ITEMS,
  type ProfileItem,
  type ProfileResponse,
  type ProfileViewer,
  type ProfileVisibility,
  type SyncedTrip,
  VISIBILITIES,
  type Visibility,
} from "../../api/accountContract";
import { PLAYER_ID_HEADER } from "../../api/contract";
import type { History } from "../../progress/history";
import { deriveStats } from "../../progress/stats";
import { api, PLAYER_ID, type SignedInDevice, TEST_SITE } from "../testApi";

type Server = ReturnType<typeof api>;
type Headers = Record<string, string>;

/** At `DEC_20`, when `api()` starts, this is today's trip in Sweden. */
const TODAY = 56;

const WON = "✅✅✅✅";
const LOST_1_AWAY = "✅✅✅🟥🟥🟥🟥🟥🟥";
const LOST_3_AWAY = "✅🟥🟥🟥🟥🟥🟥🟥🟥";
/** The guesses of `WON`. */
const WINNING_GUESSES = ["B", "C", "D", "E"];

const everyItem = (visibility: Visibility): ProfileVisibility => ({
  statistics: visibility,
  recentTrips: visibility,
});

const read = ({ get }: Server, headers: Headers = {}, name = "Ada") =>
  get(`/api/profiles/${encodeURIComponent(name)}`, headers);

const profileOf = async (server: Server, headers: Headers = {}) =>
  (await (await read(server, headers)).json()) as ProfileResponse;

const itemsIn = (profile: ProfileResponse) => PROFILE_ITEMS.filter((item) => item in profile);

/** Stores the account's choices, or that it hasn't been asked. */
function choose({ sqlite }: Server, { id }: SignedInDevice, chosen: ProfileVisibility | null) {
  sqlite.run("DELETE FROM profile_visibility WHERE account_id = ?1", [id]);
  if (!chosen) return;
  sqlite.run("INSERT INTO profile_visibility VALUES (?1, ?2, ?3, 1)", [
    id,
    chosen.statistics,
    chosen.recentTrips,
  ]);
}

async function finish(
  { post }: Server,
  device: SignedInDevice,
  trips: Record<number, string | Partial<SyncedTrip>>,
) {
  const entries = Object.entries(trips).map(([trip, game]) => ({
    trip: Number(trip),
    emojiLine: WON,
    hints: 0,
    ...(typeof game === "string" ? { emojiLine: game } : game),
  }));
  const response = await post("/api/account/sync", JSON.stringify({ revision: null, entries }), {
    ...device.gameHeaders,
    ...device.accountHeaders,
  });
  expect(((await response.json()) as { rejected: number[] }).rejected).toEqual([]);
}

async function ask({ post }: Server, from: SignedInDevice, to: SignedInDevice) {
  const body = JSON.stringify({ username: to.username });
  expect((await post("/api/friends/requests", body, from.accountHeaders)).status).toBe(200);
}

async function befriend(server: Server, one: SignedInDevice, other: SignedInDevice) {
  await ask(server, one, other);
  await ask(server, other, one);
}

/** Declines a request, takes one back or ends a friendship: whatever there is between the two. */
async function drop(server: Server, device: SignedInDevice, other: SignedInDevice) {
  const lists = (await (
    await server.get("/api/friends", { Cookie: device.cookie })
  ).json()) as FriendsResponse;
  const named = ({ username }: { username: string }) => username === other.username;
  const friend = lists.friends.find(named);
  const path = friend
    ? `/api/friends/${friend.id}`
    : `/api/friends/requests/${[...lists.incoming, ...lists.outgoing].find(named)!.id}`;
  const response = await server.send("DELETE", path, { headers: device.accountHeaders });
  expect(response.status).toBe(204);
}

type Viewing = (server: Server, ada: SignedInDevice, bo: SignedInDevice) => Promise<Headers>;

/** Every kind of viewer of Ada's profile: who the reply says it is, and how it comes to be. */
const VIEWERS: [string, ProfileViewer, Viewing][] = [
  ["signed out", "signed-out", async () => ({})],
  ["with only a player ID", "signed-out", async () => ({ [PLAYER_ID_HEADER]: PLAYER_ID })],
  [
    "a friend whose app doesn't say they are signed in",
    "signed-out",
    async (server, ada, bo) => {
      await befriend(server, ada, bo);
      return { Cookie: bo.cookie };
    },
  ],
  ["a stranger", "stranger", async (_server, _ada, bo) => bo.gameHeaders],
  [
    "a friend's friend",
    "stranger",
    async (server, ada, bo) => {
      const cy = await server.signIn("Cy");
      await befriend(server, ada, cy);
      await befriend(server, cy, bo);
      return bo.gameHeaders;
    },
  ],
  [
    "someone who has asked Ada",
    "requested",
    async (server, ada, bo) => {
      await ask(server, bo, ada);
      return bo.gameHeaders;
    },
  ],
  [
    "someone Ada has declined",
    "requested",
    async (server, ada, bo) => {
      await ask(server, bo, ada);
      await drop(server, ada, bo);
      return bo.gameHeaders;
    },
  ],
  [
    "someone who took a declined request back",
    "stranger",
    async (server, ada, bo) => {
      await ask(server, bo, ada);
      await drop(server, ada, bo);
      await drop(server, bo, ada);
      return bo.gameHeaders;
    },
  ],
  [
    "someone Ada has asked",
    "asked",
    async (server, ada, bo) => {
      await ask(server, ada, bo);
      return bo.gameHeaders;
    },
  ],
  [
    "someone who declined Ada",
    "stranger",
    async (server, ada, bo) => {
      await ask(server, ada, bo);
      await drop(server, bo, ada);
      return bo.gameHeaders;
    },
  ],
  [
    "a former friend",
    "stranger",
    async (server, ada, bo) => {
      await befriend(server, ada, bo);
      await drop(server, ada, bo);
      return bo.gameHeaders;
    },
  ],
  [
    "a friend",
    "friend",
    async (server, ada, bo) => {
      await befriend(server, ada, bo);
      return bo.gameHeaders;
    },
  ],
  ["Ada", "holder", async (_server, ada) => ada.gameHeaders],
];

/** Those who are told that Ada takes no requests: whoever's request would be refused. */
const TOLD_REQUESTS_ARE_OFF = [
  "signed out",
  "with only a player ID",
  "a friend whose app doesn't say they are signed in",
  "a stranger",
  "a friend's friend",
  "someone who took a declined request back",
  "a former friend",
];

const takeNoRequests = ({ sqlite }: Server, { id }: SignedInDevice) =>
  sqlite.run("UPDATE accounts SET accepts_friend_requests = 0 WHERE id = ?1", [id]);

/** The levels at which each viewer sees an item. */
const SEES: Record<ProfileViewer, readonly Visibility[]> = {
  "signed-out": ["anyone"],
  stranger: ["anyone"],
  requested: ["anyone"],
  asked: ["anyone"],
  friend: ["friends", "anyone"],
  holder: ["nobody", "friends", "anyone"],
};

const EVERY_CHOICE: ProfileVisibility[] = VISIBILITIES.flatMap((statistics) =>
  VISIBILITIES.map((recentTrips) => ({ statistics, recentTrips })),
);

describe.each(VIEWERS)("the profile, to %s", (who, viewer, viewing) => {
  let server: Server;
  let ada: SignedInDevice;
  let headers: Headers;
  beforeEach(async () => {
    server = api();
    ada = await server.signIn("Ada");
    const bo = await server.signIn("Bo");
    await finish(server, ada, {
      54: LOST_1_AWAY,
      55: { guesses: WINNING_GUESSES },
      56: { guesses: WINNING_GUESSES },
    });
    headers = await viewing(server, ada, bo);
  });

  /** The keys of a reply with these items and nothing to say about the rest. */
  const keysWith = (items: readonly ProfileItem[]) =>
    [
      "username",
      "viewer",
      ...(viewer === "friend" ? ["friendId"] : []),
      ...(viewer === "holder" ? ["visibility"] : []),
      ...items,
    ].sort();

  test.each(PROFILE_ITEMS.flatMap((item) => VISIBILITIES.map((level) => [item, level] as const)))(
    "with %s at %s and the rest at nobody",
    async (item, level) => {
      const chosen = { ...everyItem("nobody"), [item]: level };
      choose(server, ada, chosen);

      const profile = await profileOf(server, headers);

      const shown = SEES[viewer].includes(level) ? [item] : [];
      const items = viewer === "holder" ? PROFILE_ITEMS : shown;
      expect(Object.keys(profile).sort()).toEqual(keysWith(items));
      expect(profile).toMatchObject({ username: "Ada", viewer });
      if (viewer === "holder") expect(profile.visibility).toEqual(chosen);
    },
  );

  test("with every mix of levels", async () => {
    for (const chosen of EVERY_CHOICE) {
      choose(server, ada, chosen);
      const shown = PROFILE_ITEMS.filter((item) => SEES[viewer].includes(chosen[item]));
      const profile = await profileOf(server, headers);
      expect({ chosen, keys: Object.keys(profile).sort() }).toEqual({
        chosen,
        keys: keysWith(shown),
      });
    }
  });

  test("before Ada has been asked", async () => {
    choose(server, ada, null);

    const profile = await profileOf(server, headers);

    expect(Object.keys(profile).sort()).toEqual(keysWith(viewer === "holder" ? PROFILE_ITEMS : []));
    expect(profile.visibility).toBe(viewer === "holder" ? null : undefined);
  });

  test("reads the same whatever the reason that nothing shows", async () => {
    if (viewer === "holder") return;
    const replyTo = async (chosen: ProfileVisibility | null) => {
      choose(server, ada, chosen);
      const response = await read(server, headers);
      return [response.status, [...response.headers], await response.text()];
    };

    const notAsked = await replyTo(null);

    expect(notAsked[0]).toBe(200);
    expect(await replyTo(everyItem("nobody"))).toEqual(notAsked);
    if (viewer !== "friend") expect(await replyTo(everyItem("friends"))).toEqual(notAsked);
  });

  test("reads no history when nothing shows, and never the guesses", async () => {
    const prepare = server.d1.prepare.bind(server.d1);
    let queries: string[] = [];
    server.d1.prepare = (query) => {
      queries.push(query);
      return prepare(query);
    };
    const readsHistory = () => queries.some((query) => query.includes("history_entries"));

    choose(server, ada, everyItem("nobody"));
    await profileOf(server, headers);
    expect(readsHistory()).toBe(viewer === "holder");

    queries = [];
    choose(server, ada, everyItem("anyone"));
    await profileOf(server, headers);
    expect(readsHistory()).toBe(true);
    expect(queries.filter((query) => /guesses|SELECT \*/.test(query))).toEqual([]);
  });

  test("holds nothing but what the contract names, even with everything shown", async () => {
    choose(server, ada, everyItem("anyone"));

    const response = await read(server, headers);
    const body = await response.text();

    const { distribution, ...figures } = (JSON.parse(body) as ProfileResponse).statistics!;
    expect({ ...JSON.parse(body), statistics: figures }).toEqual({
      username: "Ada",
      viewer,
      ...(viewer === "friend" && { friendId: expect.stringMatching(/^[0-9a-f]{64}$/) }),
      ...(viewer === "holder" && { visibility: everyItem("anyone") }),
      statistics: {
        played: 3,
        winPercent: 67,
        perfectPercent: 67,
        hintFreeWinPercent: 67,
        hints: 0,
        last10: 67,
        currentStreak: 2,
        longestStreak: 2,
      },
      recentTrips: [
        { trip: 55, won: true, perfect: true, extra: 0, away: null, hintsUsed: 0 },
        { trip: 54, won: false, perfect: false, extra: null, away: 1, hintsUsed: 0 },
      ],
    });
    for (const row of distribution) {
      expect(Object.keys(row).sort()).toEqual(["games", "label", "withHints"]);
    }
    const { email_hash: emailHash } = server.sqlite
      .query<{ email_hash: string }, [string]>("SELECT email_hash FROM accounts WHERE id = ?1")
      .get(ada.id)!;
    for (const secret of [ada.id, ada.playerHash, emailHash, "✅", "🟥", "uess", '"B"']) {
      expect(body).not.toContain(secret);
    }
  });

  test("tells that Ada takes no requests only if asking would be refused", async () => {
    choose(server, ada, everyItem("anyone"));
    const before = await profileOf(server, headers);
    expect(before.requestsOff).toBeUndefined();

    takeNoRequests(server, ada);

    const told = TOLD_REQUESTS_ARE_OFF.includes(who);
    expect(await profileOf(server, headers)).toEqual({
      ...before,
      ...(told && { requestsOff: true }),
    });
    if (!("Akle-Account" in headers) || viewer === "holder") return;
    const asked = await server.post("/api/friends/requests", JSON.stringify({ username: "Ada" }), {
      ...headers,
      Origin: TEST_SITE,
    });
    expect(asked.status).toBe(told ? 403 : 200);
  });

  test("is never stored by a cache", async () => {
    for (const chosen of [null, everyItem("friends"), everyItem("anyone")]) {
      choose(server, ada, chosen);
      expect((await read(server, headers)).headers.get("Cache-Control")).toBe("no-store");
    }
  });
});

describe("who may see a profile", () => {
  test("changes as soon as a friendship is made or ended, by either side", async () => {
    const server = api();
    const [ada, bo] = [await server.signIn("Ada"), await server.signIn("Bo")];
    const seen = async () => itemsIn(await profileOf(server, bo.gameHeaders));

    await ask(server, bo, ada);
    expect(await seen()).toEqual([]);
    await ask(server, ada, bo);
    expect(await seen()).toEqual([...PROFILE_ITEMS]);
    await drop(server, ada, bo);
    expect(await seen()).toEqual([]);

    await befriend(server, ada, bo);
    expect(await seen()).toEqual([...PROFILE_ITEMS]);
    await drop(server, bo, ada);
    expect(await seen()).toEqual([]);
  });

  test("comes with the ID that the friend's own list has for the holder", async () => {
    const server = api();
    const [ada, bo] = [await server.signIn("Ada"), await server.signIn("Bo")];
    await befriend(server, ada, bo);
    const lists = (await (
      await server.get("/api/friends", { Cookie: bo.cookie })
    ).json()) as FriendsResponse;

    expect((await profileOf(server, bo.gameHeaders)).friendId).toBe(lists.friends[0]!.id);
  });

  test("goes by the holder's choice, not the viewer's own", async () => {
    const server = api();
    const [ada, bo] = [await server.signIn("Ada"), await server.signIn("Bo")];
    choose(server, ada, everyItem("nobody"));
    choose(server, bo, everyItem("anyone"));

    expect(itemsIn(await profileOf(server, bo.gameHeaders))).toEqual([]);
  });

  test.each(["on", "off"])(
    "doesn't tell someone declined from someone still waiting, with requests %s",
    async (requests) => {
      /** What Bo gets while his request stands, and once he has taken it back. */
      const seen = async (declined: boolean) => {
        const server = api();
        const [ada, bo] = [await server.signIn("Ada"), await server.signIn("Bo")];
        await ask(server, bo, ada);
        if (declined) await drop(server, ada, bo);
        if (requests === "off") takeNoRequests(server, ada);
        const reply = async () => {
          const response = await read(server, bo.gameHeaders);
          return [response.status, [...response.headers], await response.text()];
        };
        const asking = await reply();
        await drop(server, bo, ada);
        return [asking, await reply()];
      };

      const waiting = await seen(false);

      expect(await seen(true)).toEqual(waiting);
      expect(waiting[0]![2]).toBe('{"username":"Ada","viewer":"requested"}');
    },
  );

  test.each([
    ["no session", ({ id }: SignedInDevice) => ({ [ACCOUNT_HEADER]: id })],
    [
      "another account's session",
      ({ id }: SignedInDevice, bo: SignedInDevice) => ({ ...bo.gameHeaders, [ACCOUNT_HEADER]: id }),
    ],
  ])("is refused to an account header with %s, for any name", async (_which, headersFor) => {
    const server = api();
    const [ada, bo] = [await server.signIn("Ada"), await server.signIn("Bo")];
    const headers: Headers = headersFor(ada, bo);

    for (const name of ["Ada", "Nobody"]) {
      const response = await read(server, headers, name);
      expect(response.status).toBe(401);
      expect(response.headers.get("Cache-Control")).toBe("no-store");
      expect(await response.text()).toBe("");
    }
  });
});

describe("a profile's address", () => {
  test("finds the account by any spelling, and answers with the holder's", async () => {
    const server = api();
    await server.signIn("Snabb Älg");

    for (const name of ["Snabb Älg", "snabbälg", "SNABB-ÄLG", "snabb_a\u0308lg"]) {
      expect(await (await read(server, {}, name)).json()).toEqual({
        username: "Snabb Älg",
        viewer: "signed-out",
      });
    }
    expect((await read(server, {}, "Snabb Alg")).status).toBe(404);
  });

  test("gives the same 404 for a player without an account as for a name nobody has", async () => {
    const server = api();
    const ada = await server.signIn("Ada");
    const saved = await server.send("PUT", "/api/player/nickname", {
      body: JSON.stringify({ nickname: "Smeknamn" }),
      headers: { [PLAYER_ID_HEADER]: PLAYER_ID },
    });
    expect(saved.status).toBe(200);

    for (const headers of [{}, { [PLAYER_ID_HEADER]: PLAYER_ID }, ada.gameHeaders]) {
      const paths = [
        "Nobody",
        "Smeknamn",
        "--",
        "%20",
        "%E0%A4%A",
        "%",
        "%00",
        "a".repeat(576),
        "a".repeat(577),
        "%F0%9F%A6%8C".repeat(200),
      ];
      for (const path of paths) {
        const response = await server.get(`/api/profiles/${path}`, headers);
        expect({
          path,
          status: response.status,
          headers: [...response.headers],
          body: await response.text(),
        }).toEqual({ path, status: 404, headers: [["cache-control", "no-store"]], body: "" });
      }
    }
  });

  test("shows the account when a player without one has the same name", async () => {
    const server = api();
    await server.send("PUT", "/api/player/nickname", {
      body: JSON.stringify({ nickname: "Ada" }),
      headers: { [PLAYER_ID_HEADER]: PLAYER_ID },
    });
    await server.signIn("Ada");

    expect(await profileOf(server)).toEqual({ username: "Ada", viewer: "signed-out" });
  });

  test("leads nowhere once the account has another name or is gone", async () => {
    const server = api();
    const ada = await server.signIn("Ada");
    const renamed = await server.send("PUT", "/api/account/username", {
      body: JSON.stringify({ username: "Eva" }),
      headers: ada.accountHeaders,
    });
    expect(renamed.status).toBe(200);
    expect((await read(server, {}, "Ada")).status).toBe(404);
    expect((await read(server, {}, "Eva")).status).toBe(200);

    expect(
      (await server.send("DELETE", "/api/account", { headers: ada.accountHeaders })).status,
    ).toBe(204);
    expect((await read(server, {}, "Eva")).status).toBe(404);
  });

  test("takes the longest name there can be", async () => {
    const server = api();
    // Three bytes a code unit, the most there can be, and 64 code units.
    const longest = "ḁ".repeat(64);
    await server.signIn(longest);

    expect((await read(server, {}, longest)).status).toBe(200);
  });
});

/** Ada, who shows everybody everything, with these trips. */
async function adaWith(trips: Parameters<typeof finish>[2], startAt?: number) {
  const server = api(startAt);
  const ada = await server.signIn("Ada");
  choose(server, ada, everyItem("anyone"));
  await finish(server, ada, trips);
  return server;
}

describe("the statistics on a profile", () => {
  test("are the personal stats of the same history, but for which row is today's", async () => {
    const server = await adaWith({
      50: "✅🟥✅✅✅",
      51: { hints: 2 },
      52: LOST_1_AWAY,
      53: { emojiLine: LOST_3_AWAY, hints: 1 },
      55: WON,
      56: WON,
    });
    const played = (won: boolean, emojiLine: string, extra: number | null, hintsUsed = 0) => ({
      won,
      emojiLine,
      extra,
      hintsUsed,
      perfect: extra === 0 && hintsUsed === 0,
    });
    const history: History = {
      50: played(true, "✅🟥✅✅✅", 1),
      51: played(true, WON, 0, 2),
      52: played(false, LOST_1_AWAY, null),
      53: played(false, LOST_3_AWAY, null, 1),
      55: played(true, WON, 0),
      56: played(true, WON, 0),
    };
    const { distribution, ...figures } = deriveStats(history, TODAY, {
      52: 4,
      53: 4,
    });

    const { statistics } = await profileOf(server);

    expect(statistics).toEqual({
      ...figures,
      distribution: distribution.map(({ label, games, withHints }) => ({
        label,
        games,
        withHints,
      })),
    });
    const row = (label: string) => statistics!.distribution.find((each) => each.label === label);
    expect(row("1 ifrån")).toMatchObject({ games: 1, withHints: 0 });
    expect(row("3+ ifrån")).toMatchObject({ games: 1, withHints: 1 });
  });
});

describe("the current streak in the statistics on a profile", () => {
  test.each([
    ["counts today's win", { 54: WON, 55: WON, 56: WON }, 3],
    ["stays while today's trip isn't finished", { 54: WON, 55: WON }, 2],
    ["is over after a day missed", { 53: WON, 54: WON }, 0],
    ["is over after a loss today", { 54: WON, 55: WON, 56: LOST_1_AWAY }, 0],
    ["counts a win east of Sweden, where the next day has come", { 55: WON, 56: WON, 57: WON }, 3],
    ["is 0 without any trips", {}, 0],
  ])("%s", async (_what, trips, streak) => {
    expect((await profileOf(await adaWith(trips))).statistics!.currentStreak).toBe(streak);
  });
});

describe("the recent trips on a profile", () => {
  const tripsShown = async (server: Server) =>
    (await profileOf(server)).recentTrips!.map(({ trip }) => trip);

  test("never have today's trip, or one a holder east of Sweden is ahead with", async () => {
    expect(await tripsShown(await adaWith({ 55: WON, 56: WON, 57: WON }))).toEqual([55]);
    expect(await tripsShown(await adaWith({ 56: WON }))).toEqual([]);
  });

  test("have today's from midnight in Sweden", async () => {
    const midnight = Date.UTC(2026, 11, 20, 23, 0);
    const server = await adaWith({ 55: WON, 56: WON }, midnight - 1);
    expect(await tripsShown(server)).toEqual([55]);

    server.passTime(1);
    expect(await tripsShown(server)).toEqual([56, 55]);
  });

  test("leave out today's trip for the holder too", async () => {
    const server = await adaWith({ 55: WON, 56: WON });
    const ada = await server.signIn("Ada");

    const { recentTrips } = await profileOf(server, ada.gameHeaders);
    expect(recentTrips!.map(({ trip }) => trip)).toEqual([55]);
  });

  test("are the 10 latest, newest first, however many days apart", async () => {
    const played = [30, 41, 42, 43, 44, 46, 47, 48, 50, 52, 53, 54];
    const server = await adaWith(Object.fromEntries(played.map((trip) => [trip, WON])));

    expect(await tripsShown(server)).toEqual([54, 53, 52, 50, 48, 47, 46, 44, 43, 42]);
  });

  test("tell how each went, and how many hints it took", async () => {
    const server = await adaWith({
      53: { emojiLine: LOST_3_AWAY, hints: 1 },
      54: { emojiLine: "✅🟥✅✅✅", hints: 2 },
    });

    expect((await profileOf(server)).recentTrips).toEqual([
      { trip: 54, won: true, perfect: false, extra: 1, away: null, hintsUsed: 2 },
      { trip: 53, won: false, perfect: false, extra: null, away: 3, hintsUsed: 1 },
    ]);
  });
});
