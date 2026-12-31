import { describe, expect, test } from "bun:test";
import {
  ACCOUNT_HEADER,
  MAX_SYNC_BODY_BYTES,
  MAX_SYNC_ENTRIES,
  type SyncedTrip,
  type SyncResponse,
} from "../../api/accountContract";
import { guessLimit } from "../../engine/guessLimit";
import type { History } from "../../progress/history";
import { deriveStats } from "../../progress/stats";
import { rowsWritten } from "../../testSupport/sqliteD1";
import { api, type SignedInDevice } from "../testApi";

type Server = ReturnType<typeof api>;

/** A finished daily trip. Every test trip has distance 4 and a guess limit of 9. */
const finished = (trip: number, emojiLine = "✅✅✅✅", hints = 0): SyncedTrip => ({
  trip,
  emojiLine,
  hints,
});

const headersOf = (device: SignedInDevice) => ({ ...device.gameHeaders, ...device.accountHeaders });

const postSync = (server: Server, device: SignedInDevice, body: unknown) =>
  server.post("/api/account/sync", JSON.stringify(body), headersOf(device));

async function sync(
  server: Server,
  device: SignedInDevice,
  entries: unknown[],
  revision: number | null = null,
): Promise<SyncResponse> {
  const response = await postSync(server, device, { revision, entries });
  expect(response.status).toBe(200);
  return (await response.json()) as SyncResponse;
}

describe("a sync", () => {
  test("gives another device what this one finished, with its outcome worked out", async () => {
    const server = api();
    const phone = await server.signIn();
    const laptop = await server.signIn();
    await sync(server, phone, [
      finished(50),
      finished(49, "✅🟥✅✅✅", 1),
      finished(48, "🟥🟥🟥🟥🟥🟥🟥🟥✅"),
    ]);

    const pulled = await sync(server, laptop, []);

    expect(pulled).toEqual({
      revision: 3,
      username: "Ada",
      friendRequests: 0,
      askAboutProfile: false,
      rejected: [],
      entries: [
        { ...finished(48, "🟥🟥🟥🟥🟥🟥🟥🟥✅"), won: false, extra: null, perfect: false },
        { ...finished(49, "✅🟥✅✅✅", 1), won: true, extra: 1, perfect: false },
        { ...finished(50), won: true, extra: 0, perfect: true },
      ],
    });
  });

  test("tells whether the account still has to answer who may see its profile", async () => {
    const server = api();
    const phone = await server.signIn();
    server.sqlite.run("DELETE FROM profile_visibility");
    expect((await sync(server, phone, [])).askAboutProfile).toBe(true);

    await server.post("/api/account/profile", '{"show":false}', phone.accountHeaders);

    expect((await sync(server, phone, [])).askAboutProfile).toBe(false);
  });

  test("leaves the history out when the device has all of it", async () => {
    const server = api();
    const phone = await server.signIn();
    const { revision } = await sync(server, phone, [finished(50)]);

    const next = await sync(server, phone, [finished(51), finished(52)], revision);

    expect(next.revision).toBe(revision + 2);
    expect(next).not.toHaveProperty("entries");
    expect(await sync(server, phone, [], next.revision)).not.toHaveProperty("entries");
  });

  test("gives a device with an older revision everything, its own new trips included", async () => {
    const server = api();
    const phone = await server.signIn();
    const laptop = await server.signIn();
    const { revision } = await sync(server, phone, [finished(48)]);
    await sync(server, laptop, [finished(49)]);

    const caughtUp = await sync(server, phone, [finished(50)], revision);

    expect(caughtUp.entries?.map(({ trip }) => trip)).toEqual([48, 49, 50]);
  });

  test("sends the account's entry back when the device's own changed nothing", async () => {
    const server = api();
    const phone = await server.signIn();
    const { revision } = await sync(server, phone, [finished(50)]);

    const { entries } = await sync(server, phone, [finished(50, "✅✅✅✅🟥")], revision);

    expect(entries).toEqual([{ ...finished(50), won: true, extra: 0, perfect: true }]);
  });

  test("isn't taken for up to date when another device's change makes up for its own", async () => {
    const server = api();
    const phone = await server.signIn();
    const laptop = await server.signIn();
    const { revision } = await sync(server, phone, [finished(50)]);
    await sync(server, laptop, [finished(49)]);

    const { entries } = await sync(server, phone, [finished(50, "✅✅✅✅🟥")], revision);

    expect(entries?.map(({ trip }) => trip)).toEqual([49, 50]);
  });

  test("changes nothing when sent again, as after a lost reply", async () => {
    const server = api();
    const phone = await server.signIn();
    const sent = [finished(49, "✅🟥✅✅✅", 1), finished(50)];
    const first = await sync(server, phone, sent);
    const written = rowsWritten(server.sqlite);

    const again = await sync(server, phone, sent);

    expect(again).toEqual(first);
    expect(rowsWritten(server.sqlite)).toBe(written);
  });

  test("keeps the first of two games of a trip, however good the later one is", async () => {
    const games = [finished(50), finished(50, "✅✅✅✅", 1), finished(50, "✅🟥✅✅✅")];
    for (const first of games) {
      const server = api();
      const { entries: stored } = await sync(server, await server.signIn(), [first]);
      const laptop = await server.signIn();

      for (const later of games) await sync(server, laptop, [later]);

      expect((await sync(server, laptop, [])).entries).toEqual(stored!);
      expect(stored).toMatchObject([first]);
    }
  });

  test("keeps the first of one trip sent several times at once", async () => {
    const server = api();
    const phone = await server.signIn();

    const { entries } = await sync(server, phone, [
      finished(50, "✅✅✅✅🟥"),
      finished(50),
      finished(50, "✅✅✅✅🟥🟥"),
    ]);

    expect(entries?.map(({ emojiLine }) => emojiLine)).toEqual(["✅✅✅✅🟥"]);
  });

  test("gives two devices the same history and streaks, the first game of each trip", async () => {
    const server = api();
    const phone = await server.signIn();
    const laptop = await server.signIn();
    await sync(server, phone, [
      finished(52),
      finished(54),
      finished(55, "✅✅✅✅🟥"),
      finished(56),
    ]);

    const onLaptop = (
      await sync(server, laptop, [
        finished(53),
        finished(54, "✅✅✅✅🟥"),
        finished(55, "🟥🟥🟥🟥🟥🟥🟥🟥🟥"),
      ])
    ).entries!;

    expect((await sync(server, phone, [])).entries).toEqual(onLaptop);
    const history: History = Object.fromEntries(
      onLaptop.map(({ trip, hints, ...entry }) => [trip, { ...entry, hintsUsed: hints }]),
    );
    expect(history[54]?.perfect).toBe(true);
    expect(deriveStats(history, 56, {})).toMatchObject({ currentStreak: 5, longestStreak: 5 });
  });

  test("never touches another account's history", async () => {
    const server = api();
    const ada = await server.signIn("Ada");
    const bo = await server.signIn("Bo");
    await sync(server, ada, [finished(50)]);

    expect(await sync(server, bo, [])).toMatchObject({ revision: 0, username: "Bo", entries: [] });
  });

  test("counts the friend requests waiting for an answer, not those declined", async () => {
    const server = api();
    const ada = await server.signIn("Ada");
    const bo = await server.signIn("Bo");
    const cy = await server.signIn("Cy");
    server.sqlite.run("INSERT INTO friend_requests VALUES (?, ?, 1, NULL), (?, ?, 1, 2)", [
      bo.id,
      ada.id,
      cy.id,
      ada.id,
    ]);

    expect((await sync(server, ada, [])).friendRequests).toBe(1);
    expect((await sync(server, bo, [])).friendRequests).toBe(0);
  });
});

describe("the guesses of a synced trip", () => {
  const ROUTE = ["B", "C", "D", "E"];

  test("reach another device in the order they were made", async () => {
    const server = api();
    const phone = await server.signIn();
    const sent = { ...finished(50, "✅✅🟧✅✅"), guesses: ["B", "C", "X1", "D", "E"] };
    await sync(server, phone, [sent, finished(49)]);

    const { entries } = await sync(server, await server.signIn(), []);

    expect(entries?.map(({ guesses }) => guesses)).toEqual([undefined, sent.guesses]);
  });

  test("come with a result that reaches the account before the sync does", async () => {
    const server = api();
    const phone = await server.signIn();
    const item = { format: 1, kind: "daily", trip: 50, guesses: ROUTE, hints: 0 };
    await server.post("/api/results", JSON.stringify({ items: [item] }), phone.gameHeaders);

    const { entries } = await sync(server, phone, [finished(50)]);

    expect(entries).toMatchObject([{ trip: 50, guesses: ROUTE }]);
  });

  test("are filled in when the trip came without them, and reach devices that had it", async () => {
    const server = api();
    const phone = await server.signIn();
    const laptop = await server.signIn();
    const item = { format: 1, kind: "daily-backfill", trip: 50, emojiLine: "✅✅✅✅", hints: 0 };
    await server.post("/api/results", JSON.stringify({ items: [item] }), phone.gameHeaders);
    const { revision, entries: before } = await sync(server, laptop, []);
    expect(before?.[0]).not.toHaveProperty("guesses");

    await sync(server, phone, [{ ...finished(50), guesses: ROUTE }]);

    const { entries } = await sync(server, laptop, [], revision);
    expect(entries).toMatchObject([{ trip: 50, guesses: ROUTE }]);
  });

  test("aren't filled in from another game, nor changed once there", async () => {
    const server = api();
    const phone = await server.signIn();
    const { revision } = await sync(server, phone, [
      finished(49),
      { ...finished(50), guesses: ROUTE },
    ]);

    const { entries, revision: after } = await sync(server, phone, [
      { ...finished(49, "✅✅✅✅", 1), guesses: ROUTE },
      { ...finished(50), guesses: [...ROUTE].reverse() },
    ]);

    expect(entries?.map(({ guesses }) => guesses)).toEqual([undefined, ROUTE]);
    expect(after).toBe(revision);
  });

  test.each([
    ["fewer than the marks", ["B", "C", "D"]],
    ["an unknown kommun", ["B", "C", "D", "nope"]],
    ["one of the trip's ends", ["A", "B", "C", "D"]],
    ["the same kommun twice", ["B", "B", "C", "D"]],
    ["something else than text", ["B", "C", "D", 4]],
    ["no list", "BCDE"],
  ])("are left out, and the trip kept, for %s", async (_, guesses) => {
    const server = api();

    const answer = await sync(server, await server.signIn(), [{ ...finished(50), guesses }]);

    expect(answer.rejected).toEqual([]);
    expect(answer.entries).toEqual([{ ...finished(50), won: true, extra: 0, perfect: true }]);
  });
});

describe("a sent entry that can't count", () => {
  test.each([
    ["a trip not yet opened in any time zone", finished(58)],
    ["trip 0", finished(0)],
    ["half a trip number", finished(49.5)],
    ["a trip number past every schedule", finished(1e300)],
    ["more guesses than the limit", finished(49, "🟥🟥🟥🟥🟥🟥✅✅✅✅")],
    ["more on-route guesses than the distance", finished(49, "✅✅✅🟩✅")],
    ["an empty line", finished(49, "")],
    ["a mark that isn't feedback", finished(49, "✅✅⬜✅✅")],
    ["too many hints", finished(49, "✅✅✅✅", 4)],
    ["negative hints", finished(49, "✅✅✅✅", -1)],
    ["half a hint", finished(49, "✅✅✅✅", 1.5)],
    ["a line that isn't text", { trip: 49, emojiLine: ["✅", "✅", "✅", "✅"], hints: 0 }],
    ["hints that aren't a number", { trip: 49, emojiLine: "✅✅✅✅", hints: "1" }],
    ["no hints given", { trip: 49, emojiLine: "✅✅✅✅" }],
  ])("is refused for %s, and the others are kept", async (_, entry) => {
    const server = api();

    const answer = await sync(server, await server.signIn(), [finished(47), entry, finished(48)]);

    expect(answer.rejected).toEqual([entry.trip]);
    expect(answer.entries?.map(({ trip }) => trip)).toEqual([47, 48]);
  });

  test.each([[null], ["50"], [50], [[]], [{}], [{ ...finished(50), trip: "50" }]])(
    "is skipped when it names no trip: %j",
    async (entry) => {
      const server = api();

      const answer = await sync(server, await server.signIn(), [entry, finished(48)]);

      expect(answer.rejected).toEqual([]);
      expect(answer.entries?.map(({ trip }) => trip)).toEqual([48]);
    },
  );
});

describe("a sync that is refused", () => {
  const sizes = Array.from({ length: MAX_SYNC_ENTRIES + 1 }, () => finished(50));

  test.each([
    ["more entries than allowed", { revision: null, entries: sizes }],
    ["no entries", { revision: null }],
    ["entries that aren't a list", { revision: null, entries: { 0: finished(50) } }],
    ["no revision", { entries: [finished(50)] }],
    ["a revision that isn't a number", { revision: "1", entries: [finished(50)] }],
    ["a negative revision", { revision: -1, entries: [finished(50)] }],
    ["half a revision", { revision: 0.5, entries: [finished(50)] }],
    ["a body that isn't an object", [finished(50)]],
  ])("answers 400 for %s and stores nothing", async (_, body) => {
    const server = api();
    const phone = await server.signIn();

    expect((await postSync(server, phone, body)).status).toBe(400);
    expect((await sync(server, phone, [])).entries).toEqual([]);
  });

  test("answers 413 for a body over the limit", async () => {
    const server = api();
    const body = { revision: null, entries: [], padding: "x".repeat(MAX_SYNC_BODY_BYTES) };

    expect((await postSync(server, await server.signIn(), body)).status).toBe(413);
  });

  test("needs the account's header, and stores nothing for a tab showing another", async () => {
    const server = api();
    const ada = await server.signIn("Ada");
    const bo = await server.signIn("Bo");
    const body = JSON.stringify({ revision: null, entries: [finished(50)] });

    const without = await server.post("/api/account/sync", body, bo.accountHeaders);
    const others = await server.post("/api/account/sync", body, {
      ...bo.accountHeaders,
      [ACCOUNT_HEADER]: ada.id,
    });

    expect(without.status).toBe(400);
    expect(others.status).toBe(401);
    expect((await sync(server, ada, [])).entries).toEqual([]);
    expect((await sync(server, bo, [])).entries).toEqual([]);
  });
});

describe("the most a sync can send", () => {
  test("fits in the body, with every trip as long as they get", () => {
    // No scheduled trip is longer than 8 today; 12 leaves room.
    const longest = "🟥".repeat(guessLimit(12));
    const entries = Array.from({ length: MAX_SYNC_ENTRIES }, () => finished(10_000, longest, 3));

    const body = JSON.stringify({ revision: 1_000_000, entries });

    expect(new TextEncoder().encode(body).byteLength).toBeLessThan(MAX_SYNC_BODY_BYTES);
  });
});
