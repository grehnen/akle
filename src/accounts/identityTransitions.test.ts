import { describe, expect, test } from "bun:test";
import { newGame } from "../engine/game";
import { itineraryLinkPayload } from "../globalStats/itineraryResults";
import { joinGlobalStats } from "../globalStats/playerId";
import { tripLinkPayload } from "../globalStats/tripResults";
import { withdrawFromGlobalStats } from "../globalStats/withdraw";
import type { LinkedTrip } from "../freePlay/linkPayload";
import { freePlayRules } from "../freePlay/modeRules";
import { saveItinerary } from "../freePlay/itinerarySaves";
import { saveTrip } from "../freePlay/tripSaves";
import { api, DEC_20, FREE_PLAY_PATH } from "../server/testApi";
import {
  type Browser,
  browser,
  keep,
  PERFEKT,
  read,
  type Server,
  signIn,
} from "../testSupport/accountBrowser";
import { continueWithoutAccount, deleteAccount, mergeQuestion, signOut } from "./signIn";

/*
 * Whose a result is, through every change of who the device is. The device is its own player
 * (joined or not), an account's, or an account's whose session is over; under an account another
 * of these may be set aside (_Håll isär_). The changes between them:
 *
 *   own player      -> account              sign in; asked first if another account was here
 *   account         -> own player           sign out, or delete; nothing was set aside
 *   account         -> what was set aside   sign out, or delete
 *   account         -> session over         by the server
 *   session over    -> the same account     sign in; never asked
 *   session over    -> another account      sign in; asked: merge, or set aside as it is
 *   session over    -> own player, or what was set aside      _Fortsätt utan konto_
 *
 * Each test finishes a daily trip, a free-play trip and a resplan at every step, sent and unsent,
 * and then asks the server who has them. A result finished as an account may count only for that
 * account, or for the one that _Slå ihop_ moves it to. The exception is a daily trip left unfinished
 * with nothing set aside: it stays on the device, and counts for whoever finishes it. Once its account is deleted, with nothing
 * set aside, it is the device's own, as after _Lämna global statistik_.
 */

/** Every game finished in these tests, each a daily trip, a free-play trip and a resplan. */
const GAMES = ["ada", "ada unsent", "own", "own unsent", "bo", "bo unsent"] as const;
type GameName = (typeof GAMES)[number];

const ENDS = [
  ["0101", "0105"],
  ["0105", "0101"],
  ["0101", "0104"],
  ["0104", "0101"],
  ["0102", "0105"],
  ["0105", "0102"],
] as const;

const FIRST_DAILY = 41;
const dailyOf = (name: GameName) => FIRST_DAILY + GAMES.indexOf(name);
const tripOf = (index: number): LinkedTrip => {
  const [start, destination] = ENDS[index % ENDS.length]!;
  return { start, destination, mode: { kind: "standard" } };
};
const itineraryOf = (name: GameName) => [
  tripOf(GAMES.indexOf(name)),
  tripOf(GAMES.indexOf(name) + 1),
];

function played(trip: LinkedTrip) {
  const [from, to] = [trip.start, trip.destination].map((code) => FREE_PLAY_PATH.indexOf(code));
  const between = FREE_PLAY_PATH.slice(Math.min(from!, to!) + 1, Math.max(from!, to!));
  const guesses = from! < to! ? between : between.reverse();
  return { ...newGame(trip, freePlayRules(trip.mode)), guesses };
}

/** Finishes the game's daily trip, free-play trip and resplan on the device, unsent. */
function finish({ storage, history }: Browser, name: GameName) {
  keep(storage, "akle:history", { ...history(), [dailyOf(name)]: PERFEKT });
  const trip = tripOf(GAMES.indexOf(name));
  saveTrip(storage, { versionOrdinal: 0, trip, game: played(trip), drawn: false, finished: true });
  const trips = itineraryOf(name);
  const play = {
    begun: true,
    current: trips.length,
    games: trips.map((leg) => ({ ...played(leg), startedAt: DEC_20 - 60_000 })),
  };
  saveItinerary(storage, { versionOrdinal: 0, trips, play });
}

async function finishAndSend(device: Browser, name: GameName) {
  finish(device, name);
  await device.sender.sweep("load");
  await device.accountSync.sync("finish");
}

const byName = (names: string[]) => names.sort();

/**
 * Whose the results on the server are, by username, or `device` for a player without an account: a
 * game's name when all three of its results count, else the name and the kinds that do.
 */
function counted({ sqlite }: Server): Record<string, string[]> {
  const kinds: Record<string, Record<string, string[]>> = {};
  const count = (
    table: string,
    column: string,
    kind: string,
    keyOf: (name: GameName) => unknown,
  ) => {
    const rows = sqlite
      .query(
        `SELECT ${column} AS key, username FROM ${table}
         LEFT JOIN (SELECT player_hash, nickname AS username FROM accounts
                    JOIN players ON id_hash = player_hash) USING (player_hash)`,
      )
      .all() as { key: unknown; username: string | null }[];
    for (const { key, username } of rows) {
      const name = GAMES.find((game) => keyOf(game) === key) ?? String(key);
      const owner = (kinds[username ?? "device"] ??= {});
      (owner[name] ??= []).push(kind);
    }
  };
  count("daily_results", "trip_number", "daily", dailyOf);
  count("trip_results", "pool_key", "trip", (name) =>
    tripLinkPayload(0, tripOf(GAMES.indexOf(name))),
  );
  count("itinerary_results", "pool_key", "resplan", (name) =>
    itineraryLinkPayload(0, itineraryOf(name)),
  );
  return Object.fromEntries(
    Object.entries(kinds).map(([owner, games]) => [
      owner,
      byName(
        Object.entries(games).map(([name, of]) =>
          of.length === 3 ? name : `${name}: ${of.join(", ")}`,
        ),
      ),
    ]),
  );
}

/** The daily trips in each account's synced history, by game name. */
function synced({ sqlite }: Server): Record<string, string[]> {
  const rows = sqlite
    .query(
      `SELECT nickname, trip_number FROM history_entries
       JOIN accounts ON id = account_id JOIN players ON id_hash = player_hash`,
    )
    .all() as { nickname: string; trip_number: number }[];
  const histories: Record<string, string[]> = {};
  for (const { nickname, trip_number: trip } of rows) {
    (histories[nickname] ??= []).push(GAMES[trip - FIRST_DAILY] ?? String(trip));
  }
  return histories;
}

const endSessions = (server: Server) => server.sqlite.run("DELETE FROM sessions");

/** The device before Bo comes to it. */
const BEFORE = {
  "signed out of Ada": async (server: Server, device: Browser) => {
    await signIn(server, device, "Ada");
    await finishAndSend(device, "ada");
    expect(await signOut(device)).toBe("signed-out");
    finish(device, "own unsent");
  },
  "joined again since Ada": async (server: Server, device: Browser) => {
    await signIn(server, device, "Ada");
    await finishAndSend(device, "ada");
    expect(await signOut(device)).toBe("signed-out");
    joinGlobalStats(device.storage);
    await finishAndSend(device, "own");
    finish(device, "own unsent");
  },
  "Ada's session over": async (server: Server, device: Browser) => {
    await signIn(server, device, "Ada");
    await finishAndSend(device, "ada");
    endSessions(server);
    finish(device, "ada unsent");
  },
  "Ada deleted": async (server: Server, device: Browser) => {
    await signIn(server, device, "Ada");
    await finishAndSend(device, "ada");
    finish(device, "ada unsent");
    expect(await deleteAccount(device)).toBe("deleted");
  },
};
type Before = keyof typeof BEFORE;

/** How Bo leaves the device, with games not yet sent. */
const LEAVE = {
  "Logga ut": async (_server: Server, device: Browser) => {
    expect(await signOut(device)).toBe("signed-out");
  },
  "Fortsätt utan konto": async (server: Server, device: Browser) => {
    endSessions(server);
    expect(await continueWithoutAccount(device, { losing: true })).toBe("left");
  },
  "Radera kontot": async (_server: Server, device: Browser) => {
    expect(await deleteAccount(device)).toBe("deleted");
  },
};
type Leave = keyof typeof LEAVE;

async function join(device: Browser) {
  if (read(device.storage, "akle:account")) await continueWithoutAccount(device, { losing: true });
  joinGlobalStats(device.storage);
  await device.openTab().sender.sweep("join");
}

/** What the device's player does next, which sends all that would ever be sent. */
const AFTER = {
  "Gå med": (_server: Server, device: Browser) => join(device),
  "Gå med, Lämna, Gå med": async (_server: Server, device: Browser) => {
    await join(device);
    expect(await withdrawFromGlobalStats(device)).toBe(true);
    await join(device);
  },
  "Ada signs in": async (server: Server, device: Browser) => {
    await signIn(server, device, "Ada");
  },
  "Cia signs in, Slå ihop": async (server: Server, device: Browser) => {
    await signIn(server, device, "Cia", "merge");
  },
};
type After = keyof typeof AFTER;

/** What Bo leaves on the server when the two were kept apart. */
const BOS: Record<Leave, Record<string, string[]>> = {
  "Logga ut": { Bo: ["bo", "bo unsent"] },
  "Fortsätt utan konto": { Bo: ["bo"] },
  "Radera kontot": {},
};

const NOT_DAILY = "trip, resplan";

/** Everyone else's, when Bo was kept apart: as if Bo had never been there. */
const OTHERS: Record<Before, Record<After, Record<string, string[]>>> = {
  "signed out of Ada": {
    "Gå med": { Ada: ["ada"], device: ["own unsent"] },
    "Gå med, Lämna, Gå med": { Ada: ["ada"], device: [`own unsent: ${NOT_DAILY}`] },
    "Ada signs in": { Ada: ["ada", "own unsent"] },
    "Cia signs in, Slå ihop": { Ada: ["ada"], Cia: ["own unsent"] },
  },
  "joined again since Ada": {
    "Gå med": { Ada: ["ada"], device: ["own", "own unsent"] },
    "Gå med, Lämna, Gå med": {
      Ada: ["ada"],
      device: [`own unsent: ${NOT_DAILY}`, `own: ${NOT_DAILY}`],
    },
    "Ada signs in": { Ada: ["ada", "own", "own unsent"] },
    "Cia signs in, Slå ihop": { Ada: ["ada"], Cia: ["own", "own unsent"] },
  },
  "Ada's session over": {
    "Gå med": { Ada: ["ada"] },
    "Gå med, Lämna, Gå med": { Ada: ["ada"] },
    "Ada signs in": { Ada: ["ada", "ada unsent"] },
    "Cia signs in, Slå ihop": { Ada: ["ada"], Cia: ["ada unsent"] },
  },
  "Ada deleted": {
    "Gå med": { device: ["ada unsent", `ada: ${NOT_DAILY}`] },
    "Gå med, Lämna, Gå med": {
      device: [`ada unsent: ${NOT_DAILY}`, `ada: ${NOT_DAILY}`],
    },
    "Ada signs in": { Ada: ["ada unsent", `ada: ${NOT_DAILY}`] },
    "Cia signs in, Slå ihop": { Cia: ["ada unsent", `ada: ${NOT_DAILY}`] },
  },
};

const names = <Name extends string>(of: Record<Name, unknown>) => Object.keys(of) as Name[];

/** Bo signs in, plays, and has games unsent and one unfinished on leaving. */
async function bosTurn(server: Server, device: Browser, how: "merge" | "keep-apart", leave: Leave) {
  await signIn(server, device, "Bo", how);
  await finishAndSend(device, "bo");
  finish(device, "bo unsent");
  keep(device.storage, "akle:game", { tripNumber: 56, guesses: ["B", "C"] });
  await LEAVE[leave](server, device);
}

describe("Bo kept apart", () => {
  const cases = names(BEFORE).flatMap((before) =>
    names(LEAVE).flatMap((leave) => names(AFTER).map((after) => [before, leave, after] as const)),
  );

  test.each(cases)("%s; Bo: %s; then %s", async (before, leave, after) => {
    const server = api();
    const device = browser(server);
    await BEFORE[before](server, device);
    keep(device.storage, "akle:game", { tripNumber: 56, guesses: ["X1"] });
    const {
      "akle:free-play-trips": _trips,
      "akle:itineraries": _itineraries,
      ...own
    } = device.everything();

    await bosTurn(server, device, "keep-apart", leave);

    // The saved free-play trips and resplans are the device's; all else is as it was.
    expect(device.everything()).toMatchObject(own);
    expect(device.history()).toEqual(own["akle:history"]);
    expect(Object.keys(device.everything()).sort()).toEqual(
      [...Object.keys(own), "akle:free-play-trips", "akle:itineraries"].sort(),
    );

    await AFTER[after](server, device);

    expect(counted(server)).toEqual({ ...OTHERS[before][after], ...BOS[leave] });
    for (const [username, history] of Object.entries(synced(server))) {
      expect(history.filter((name) => name.startsWith("bo") !== (username === "Bo"))).toEqual([]);
    }
  });
});

describe("Bo merged without having played", () => {
  test.each(names(BEFORE))(
    "%s: what was there is in Bo's history, for every device",
    async (before) => {
      const server = api();
      const device = browser(server);
      await BEFORE[before](server, device);
      const there = Object.keys(device.history());

      await signIn(server, device, "Bo", "merge");

      expect(synced(server).Bo?.map((name) => String(dailyOf(name as GameName)))).toEqual(there);
      const elsewhere = browser(server);
      await signIn(server, elsewhere, "Bo");
      expect(Object.keys(elsewhere.history())).toEqual(there);
    },
  );
});

describe("Bo kept apart without having played", () => {
  const cases = names(BEFORE).flatMap((before) =>
    names(LEAVE).map((leave) => [before, leave] as const),
  );

  test.each(cases)("%s; Bo: %s: the device is as it was", async (before, leave) => {
    const server = api();
    const device = browser(server);
    await BEFORE[before](server, device);
    const own = device.everything();

    await signIn(server, device, "Bo", "keep-apart");
    expect(device.history()).toEqual({});
    await LEAVE[leave](server, device);

    expect(device.everything()).toEqual(own);
    expect(counted(server).Bo).toBeUndefined();
  });
});

describe("a daily trip left unfinished", () => {
  const UNFINISHED = { tripNumber: dailyOf("bo"), guesses: ["B", "C"] };
  /** The next to play finishes what is in the game slot, if anything is. */
  const finishIt = ({ storage, history }: Browser) => {
    const slot = read(storage, "akle:game");
    if (slot) keep(storage, "akle:history", { ...history(), [slot.tripNumber]: PERFEKT });
    // Its guesses aren't a real game's, so the result goes out in the short form.
    storage.removeItem("akle:game");
    return slot;
  };

  test.each(names(LEAVE))("by Bo kept apart, %s: goes with Bo", async (leave) => {
    const server = api();
    const device = browser(server);
    await BEFORE["signed out of Ada"](server, device);
    expect(device.storage.getItem("akle:game")).toBeNull();
    await signIn(server, device, "Bo", "keep-apart");
    keep(device.storage, "akle:game", UNFINISHED);

    await LEAVE[leave](server, device);

    expect(finishIt(device)).toBeNull();
    await join(device);
    expect(counted(server)).toEqual({ Ada: ["ada"], device: ["own unsent"] });
  });

  test.each(names(LEAVE))(
    "by Bo with nothing set aside, %s: whoever finishes it",
    async (leave) => {
      for (const next of ["device", "Bo", "Cia"]) {
        const server = api();
        const device = browser(server);
        const bo = await signIn(server, device, "Bo");
        keep(device.storage, "akle:game", UNFINISHED);
        await LEAVE[leave](server, device);

        if (next !== "device") {
          const isAsked = mergeQuestion(device.storage, {
            id: next === "Bo" ? bo.id : "cia",
            username: next,
          });
          if (next === "Cia") expect(isAsked).toMatchObject({ unfinishedTrip: true });
          else if (leave !== "Radera kontot") expect(isAsked).toBeUndefined();
          await signIn(server, device, next, "merge");
        }
        expect(finishIt(device)).toEqual(UNFINISHED);
        if (next === "device") await join(device);
        else {
          await device.sender.sweep("load");
          await device.accountSync.sync("finish");
        }

        expect(counted(server)).toEqual({ [next]: ["bo: daily"] });
      }
    },
  );

  test("by the device, set aside for Bo: comes back to the device", async () => {
    const server = api();
    const device = browser(server);
    await BEFORE["joined again since Ada"](server, device);
    keep(device.storage, "akle:game", UNFINISHED);
    await signIn(server, device, "Bo", "keep-apart");
    expect(finishIt(device)).toBeNull();
    expect(await signOut(device)).toBe("signed-out");

    expect(finishIt(device)).toEqual(UNFINISHED);
    await device.sender.sweep("load");

    expect(counted(server)).toEqual({ Ada: ["ada"], device: ["bo: daily", "own", "own unsent"] });
  });
});

describe("two tabs", () => {
  test.each(["merge", "keep-apart"] as const)(
    "a tab open since before sends each game as who it was finished as, Bo: %s",
    async (how) => {
      const server = api();
      const device = browser(server);
      const otherTab = { ...device, ...device.openTab() };
      await signIn(server, device, "Ada");
      await finishAndSend(otherTab, "ada");
      expect(await signOut(device)).toBe("signed-out");
      finish(otherTab, "own unsent");
      await otherTab.sender.sweep("online");
      expect(await otherTab.accountSync.sync("online")).toBe("not-signed-in");

      await signIn(server, device, "Bo", how);
      await finishAndSend(otherTab, "bo");
      endSessions(server);
      finish(otherTab, "bo unsent");
      await otherTab.sender.sweep("load");
      expect(await otherTab.accountSync.sync("load")).toBe("signed-out");
      await signIn(server, device, "Bo");
      await otherTab.sender.sweep("online");
      expect(await otherTab.accountSync.sync("online")).toBe("synced");
      expect(await signOut(otherTab)).toBe("signed-out");
      await join(device);

      const own: Record<string, string[]> =
        how === "merge"
          ? { Bo: ["bo", "bo unsent", "own unsent"] }
          : { Bo: ["bo", "bo unsent"], device: ["own unsent"] };
      expect(counted(server)).toEqual({ Ada: ["ada"], ...own });
    },
  );
});

describe("results the server won't take now", () => {
  const cases = (["merge", "keep-apart"] as const).flatMap((how) =>
    (["comes back", "Logga ut ändå"] as const).map((then) => [how, then] as const),
  );

  test.each(cases)("Bo: %s; %s", async (how, then) => {
    const server = api();
    const device = browser(server);
    await BEFORE["joined again since Ada"](server, device);
    await signIn(server, device, "Bo", how);
    await finishAndSend(device, "bo");
    finish(device, "bo unsent");
    device.recorder.intercept = ({ path }) =>
      path === "/api/results" ? new Response(null, { status: 500 }) : undefined;
    for (let press = 0; press < 6; press++) expect(await signOut(device)).toBe("unsent");

    if (then === "comes back") device.recorder.intercept = undefined;
    expect(await signOut(device, { losing: then === "Logga ut ändå" })).toBe("signed-out");
    device.recorder.intercept = undefined;
    await join(device);

    const bos = then === "comes back" ? ["bo", "bo unsent"] : ["bo"];
    expect(counted(server)).toEqual({
      Ada: ["ada"],
      ...(how === "merge"
        ? { Bo: [...bos, "own", "own unsent"] }
        : { Bo: bos, device: ["own", "own unsent"] }),
    });
  });
});

describe("Bo merged with what was there", () => {
  /** What was on the device that wasn't counted for Ada, or no longer is. */
  const moved: Record<Before, { all: string[]; sentAgain: string[] }> = {
    "signed out of Ada": { all: ["own unsent"], sentAgain: [`own unsent: ${NOT_DAILY}`] },
    "joined again since Ada": {
      all: ["own", "own unsent"],
      sentAgain: [`own unsent: ${NOT_DAILY}`, `own: ${NOT_DAILY}`],
    },
    "Ada's session over": { all: ["ada unsent"], sentAgain: [`ada unsent: ${NOT_DAILY}`] },
    "Ada deleted": {
      all: ["ada unsent", `ada: ${NOT_DAILY}`],
      sentAgain: [`ada unsent: ${NOT_DAILY}`, `ada: ${NOT_DAILY}`],
    },
  };
  const cases = names(BEFORE).flatMap((before) =>
    names(LEAVE).map((leave) => [before, leave] as const),
  );

  test.each(cases)("%s; Bo: %s; then Gå med", async (before, leave) => {
    const server = api();
    const device = browser(server);
    await BEFORE[before](server, device);

    await bosTurn(server, device, "merge", leave);
    await join(device);

    const adas: Record<string, string[]> = before === "Ada deleted" ? {} : { Ada: ["ada"] };
    const { all, sentAgain } = moved[before];
    const expected = {
      "Logga ut": { Bo: [...all, "bo", "bo unsent"].sort() },
      "Fortsätt utan konto": { Bo: [...all, "bo"].sort() },
      // Nothing is set aside and no account is left: what is on the device is its own.
      "Radera kontot": { device: [...sentAgain, "bo unsent", `bo: ${NOT_DAILY}`].sort() },
    };
    expect(counted(server)).toEqual({ ...adas, ...expected[leave] });
  });
});

describe("Cia kept apart from Bo, kept apart from Ada's device", () => {
  test.each(names(BEFORE))(
    "%s: each comes back in turn, and nothing changes hands",
    async (before) => {
      const server = api();
      const device = browser(server);
      await BEFORE[before](server, device);
      const own = device.history();
      await signIn(server, device, "Bo", "keep-apart");
      await finishAndSend(device, "bo");
      endSessions(server);
      finish(device, "bo unsent");
      const bos = device.history();
      await signIn(server, device, "Cia", "keep-apart");
      expect(device.history()).toEqual({});

      expect(await signOut(device)).toBe("signed-out");
      // As Bo left it: signed out by the server, with games waiting to be sent.
      expect(device.history()).toEqual(bos);
      expect(read(device.storage, "akle:account").username).toBe("Bo");
      expect(mergeQuestion(device.storage, { id: "cia", username: "Cia" })).toMatchObject({
        previousUsername: "Bo",
      });
      await signIn(server, device, "Bo");
      expect(counted(server).Bo).toEqual(["bo", "bo unsent"]);

      expect(await signOut(device)).toBe("signed-out");
      expect(device.history()).toEqual(own);
      await join(device);
      expect(counted(server)).toEqual({
        ...OTHERS[before]["Gå med"],
        Bo: ["bo", "bo unsent"],
      });
    },
  );
});
