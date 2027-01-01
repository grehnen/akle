import { expect } from "bun:test";
import type { AccountName } from "../api/accountContract";
import { askForLoginCode, signUp, verifyLoginCode } from "../accounts/accountClient";
import { createAccountSync } from "../accounts/accountSync";
import { completeSignIn, mergeQuestion } from "../accounts/signIn";
import { newGame } from "../engine/game";
import { finishedItinerarySaves, saveItinerary } from "../freePlay/itinerarySaves";
import type { LinkedTrip } from "../freePlay/linkPayload";
import { freePlayRules } from "../freePlay/modeRules";
import { finishedTripSaves, saveTrip } from "../freePlay/tripSaves";
import { createResultSender } from "../globalStats/resultSender";
import { RESULT_SOURCES } from "../globalStats/resultSources";
import type { SendState } from "../globalStats/sentMarker";
import { type History, readHistory } from "../progress/history";
import type { KeyValueStorage } from "../progress/storage";
import { type api, DEC_20 } from "../server/testApi";
import { recordingFetch, sharedLocks } from "./appPage";
import { settleWithoutPage } from "./settle";

/*
 * A browser whose accounts, results and history go to the Worker in-process, without any page, for
 * tests of who the device is and whose results are whose.
 */

export type Server = ReturnType<typeof api>;

export const PERFEKT = { won: true, extra: 0, perfect: true, hintsUsed: 0, emojiLine: "✅✅✅✅" };
export const PLUS_ONE = {
  won: true,
  extra: 1,
  perfect: false,
  hintsUsed: 0,
  emojiLine: "🟥✅✅✅✅",
};
export const COUNTED = { sent: { answer: "accepted" as const } };
export const GUESSES = ["B", "C", "D", "E"];
export const THERE: LinkedTrip = { start: "0101", destination: "0105", mode: { kind: "standard" } };
export const BACK: LinkedTrip = { start: "0105", destination: "0101", mode: { kind: "standard" } };
const ROUTE = ["0102", "0103", "0104"];

export const keep = (storage: KeyValueStorage, key: string, value: unknown) =>
  storage.setItem(key, JSON.stringify(value));
export const read = (storage: KeyValueStorage, key: string) =>
  JSON.parse(storage.getItem(key) ?? "null");

/** Everything the device keeps, by key. */
function browserStorage() {
  const contents = new Map<string, string>();
  const storage: KeyValueStorage = {
    getItem: (key) => contents.get(key) ?? null,
    setItem: (key, value) => void contents.set(key, value),
    removeItem: (key) => void contents.delete(key),
  };
  const everything = () =>
    Object.fromEntries([...contents].map(([key, text]) => [key, JSON.parse(text)]));
  return { storage, everything };
}

/** A browser with `history` finished on it, joined as `playerId` if given, and one of its tabs. */
export function browser(
  server: Server,
  { playerId, history = {} }: { playerId?: string; history?: History } = {},
) {
  const { storage, everything } = browserStorage();
  if (playerId !== undefined) keep(storage, "akle:player", playerId);
  if (Object.keys(history).length > 0) keep(storage, "akle:history", history);
  const recorder = recordingFetch(server);
  const { fetch } = recorder;
  const locks = sharedLocks();
  const openTab = () => {
    const sender = createResultSender({ storage, fetch, sources: RESULT_SOURCES, locks });
    const accountSync = createAccountSync({ storage, fetch, sender, locks });
    return { storage, fetch, sender, accountSync };
  };
  return { ...openTab(), openTab, recorder, everything, history: () => readHistory(storage) };
}
export type Browser = ReturnType<typeof browser>;

/** Sends what a finish sets going to its end. */
export const settle = settleWithoutPage;

/** Logs in by an emailed code, creating the account the first time, but leaves the device as is. */
export async function logIn(server: Server, { fetch, storage }: Browser, name: string) {
  const asked = await askForLoginCode(fetch, `${name}@example.com`);
  if (asked.kind !== "ok") throw new Error(`No code: ${asked.kind}`);
  const { loginId } = asked.value;
  const code = server.mailbox.sent.at(-1)!.code;
  const playerId = read(storage, "akle:player") ?? undefined;
  const verified = await verifyLoginCode(fetch, playerId, { loginId, code });
  if (verified.kind !== "ok") throw new Error(`Not verified: ${verified.kind}`);
  if (verified.value.kind === "signed-in") return verified.value.account;
  const created = await signUp(fetch, {
    loginId,
    username: name,
    noticeDate: "2026-12-23",
    toldAboutProfile: true,
  });
  if (created.kind !== "ok") throw new Error(`No account: ${created.kind}`);
  return created.value;
}

export async function signIn(
  server: Server,
  device: Browser,
  name: string,
  how: "merge" | "keep-apart" = "merge",
): Promise<AccountName> {
  const account = await logIn(server, device, name);
  const question = mergeQuestion(device.storage, account);
  expect(await completeSignIn(device, account, { how, question })).toBe("signed-in");
  await settle();
  return account;
}

const game = (trip: LinkedTrip, guesses: string[]) => ({
  ...newGame(trip, freePlayRules(trip.mode)),
  guesses,
});
/** A resplan's games carry when each trip started. */
const started = (trip: LinkedTrip, guesses: string[]) => ({
  ...game(trip, guesses),
  startedAt: DEC_20 - 60_000,
});

/** A finished free-play trip on the device, unsent. */
export const finishTrip = (storage: KeyValueStorage, trip = THERE, guesses = ROUTE) =>
  saveTrip(storage, {
    versionOrdinal: 0,
    trip,
    game: game(trip, guesses),
    drawn: false,
    finished: true,
  });

/** A finished resplan on the device, unsent. */
export const finishItinerary = (storage: KeyValueStorage) =>
  saveItinerary(storage, {
    versionOrdinal: 0,
    trips: [THERE, BACK],
    play: {
      begun: true,
      current: 2,
      games: [started(THERE, ROUTE), started(BACK, [...ROUTE].reverse())],
    },
  });

export const sentStates = (storage: KeyValueStorage) =>
  [...finishedTripSaves(storage), ...finishedItinerarySaves(storage)].map(
    ({ sent }: SendState) => sent?.answer ?? null,
  );

export const poolPlayers = async (server: Server, trip: number): Promise<number> =>
  (await (await server.get(`/api/daily/${trip}`)).json()).players;
