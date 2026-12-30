/**
 * PROTOTYPE (throwaway): how a leaderboard row shows that it belongs to an account. Three variants
 * on the real free-play result page, `/fri?variant=A|B|C`, with a made-up device and API: nothing
 * is stored or sent. Dev only.
 */
import type { TripLeaderboardRow } from "../../../api/contract";
import { bundledDataSource } from "../../../data/bundledDataSource";
import { newGame } from "../../../engine/game";
import { startTime, stopTimeAtWin, tripTime } from "../../../engine/tripTime";
import { loadCurrentVersion } from "../../../freePlay/currentVersion";
import { encodeLinkPayload, type LinkedTrip } from "../../../freePlay/linkPayload";
import { freePlayRules } from "../../../freePlay/modeRules";
import { saveTrip } from "../../../freePlay/tripSaves";
import type { ApiFetch } from "../../../globalStats/apiClient";
import { shortestRoute } from "../../../graph/routes";
import { memoryStorage } from "../../../progress/storage";

/** The mark's data, which the real API doesn't send yet. */
export type MarkedRow = { account?: boolean };

export type VariantKey = "A" | "B" | "C";
export const VARIANTS: { key: VariantKey; name: string }[] = [
  { key: "A", name: "Ikon före" },
  { key: "B", name: "Ikon efter" },
  { key: "C", name: "Understruket" },
];

const param = (name: string) => new URLSearchParams(location.search).get(name);

/** Read once: the app may rewrite the address, and the bar puts it back. */
let variant: VariantKey | undefined = import.meta.env.DEV
  ? VARIANTS.find(({ key }) => key === param("variant"))?.key
  : undefined;
/** `rad=smal`: a tie-breaker trip, whose rows also hold a time, so names get the least room. */
export const narrow = import.meta.env.DEV && param("rad") === "smal";

export const currentVariant = () => variant;
export function chooseVariant(key: VariantKey) {
  variant = key;
  const url = new URL(location.href);
  url.searchParams.set("variant", key);
  history.replaceState(history.state, "", url);
}

const ACCOUNT = { id: "proto", username: "Kartnörden" };

type Person = [name: string | null, account: boolean];
/** The interesting cases: a Smeknamn equal to a username, an emoji posing as a mark, long names. */
const PEOPLE: Person[] = [
  ["Ada", true],
  ["Snabb Älg7", true],
  ["Ada", false],
  [null, false],
  ["Ada ✅", false],
  ["Åkaren från Norrköping 12", true],
  [ACCOUNT.username, true],
  ["RallarRosen42", false],
  ["Bo 👤", false],
  ["Tågluffaren i Jokkmokk 9", false],
  ["🚂 Lok-Lisa", true],
  [null, false],
  ["Göta", true],
  ["PigghajMalmö88", false],
];
const FRIENDS = new Set(["Ada", "Snabb Älg7", "Göta", ACCOUNT.username]);

/** The app writes the trip's link to the address; this keeps the prototype's own parameters in it. */
function keepParameters() {
  const replaceState = history.replaceState.bind(history);
  history.replaceState = (state, unused, target) => {
    const url = new URL(target ?? location.href, location.href);
    if (variant) url.searchParams.set("variant", variant);
    if (narrow) url.searchParams.set("rad", "smal");
    replaceState(state, unused, url);
  };
}

export async function prototypeDevice() {
  keepParameters();
  const { graph, ordinal } = await loadCurrentVersion(bundledDataSource, new Date());
  const trip: LinkedTrip = {
    start: "0380",
    destination: "0480",
    mode: { kind: narrow ? "tie-breaker" : "standard" },
  };
  const route = shortestRoute(graph, trip.start, trip.destination, new Set())!.filter(
    (code) => code !== trip.start && code !== trip.destination,
  );
  const wonAt = Date.now() - 60_000;
  const started = startTime(newGame(trip, freePlayRules(trip.mode)), wonAt - 83_400);
  const game = stopTimeAtWin(graph, { ...started, guesses: route }, wonAt);

  const storage = memoryStorage();
  storage.setItem("akle:account", JSON.stringify({ ...ACCOUNT, historyRevision: null }));
  saveTrip(storage, { versionOrdinal: ordinal, trip, game, drawn: false, finished: true });

  const board = (friends: boolean) => {
    const people = friends
      ? PEOPLE.filter(([name, account]) => account && FRIENDS.has(name ?? ""))
      : PEOPLE;
    const rows = people.map(([name, account], index): TripLeaderboardRow & MarkedRow => {
      const you = name === ACCOUNT.username;
      const extra = Math.max(0, Math.floor(index / 2) - 1);
      const perfect = you || extra === 0;
      return {
        rank: index + 1,
        name,
        you,
        won: true,
        perfect,
        extra: perfect ? 0 : extra,
        away: null,
        givenUp: false,
        hintsUsed: !perfect && index % 3 === 0 ? 1 : 0,
        timeouts: 0,
        score: perfect ? -1 : extra,
        time: narrow ? (you ? (tripTime(game) ?? null) : 512 + index * 97) : null,
        // Under Vänner everyone has an account, so nobody is marked.
        ...(!friends && { account }),
      };
    });
    const own = rows.find((row) => row.you) ?? null;
    return { players: rows.length, rows, own, nickname: ACCOUNT.username };
  };

  const json = (body: unknown) => Promise.resolve(Response.json(body));
  const apiFetch = ((input: unknown) => {
    const path = String(input);
    if (path.includes("/api/boards/trip/")) return json(board(path.includes("/friends")));
    if (path.endsWith("/api/results")) return json({ answers: ["accepted"] });
    return Promise.resolve(new Response(null, { status: 503 }));
  }) as ApiFetch;

  return {
    storage,
    sessionStorage: memoryStorage(),
    apiFetch,
    path: "/fri",
    search: `?r=${encodeLinkPayload({ versionOrdinal: ordinal, trips: [trip] })}`,
  };
}
