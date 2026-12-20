import { describe, expect, test } from "bun:test";
import { newGame } from "../engine/game";
import type { LinkedTrip } from "../freePlay/linkPayload";
import { freePlayRules } from "../freePlay/modeRules";
import { resumeTrip, saveTrip, tripSendState } from "../freePlay/tripSaves";
import { buildGraphVersion } from "../graph/graphVersion";
import { memoryStorage } from "../progress/storage";
import { answered } from "./sentMarker";
import { unsentTripResults } from "./tripResults";

// Nynäshamn ── Haninge ── Salem ── Trosa.
const graph = buildGraphVersion({
  id: "current",
  startsAtTrip: 1,
  kommuner: [
    { code: "0192", name: "Nynäshamn" },
    { code: "0136", name: "Haninge" },
    { code: "0128", name: "Salem" },
    { code: "0488", name: "Trosa" },
  ],
  links: [
    { between: ["0192", "0136"], kind: "land" },
    { between: ["0136", "0128"], kind: "land" },
    { between: ["0128", "0488"], kind: "land" },
  ],
});

const standard: LinkedTrip = { start: "0192", destination: "0488", mode: { kind: "standard" } };
const unlimited: LinkedTrip = { ...standard, mode: { kind: "unlimited" } };
const route = ["0136", "0128"];

const gameOf = (trip: LinkedTrip, guesses: string[]) => ({
  ...newGame(trip, freePlayRules(trip.mode)),
  guesses,
});

function save(
  storage: ReturnType<typeof memoryStorage>,
  trip: LinkedTrip,
  guesses: string[],
  finished: boolean,
) {
  saveTrip(storage, {
    versionOrdinal: 0,
    trip,
    game: gameOf(trip, guesses),
    drawn: false,
    finished,
  });
}

describe("unsent free-play trip results", () => {
  test("are the finished saves, most recently played first, sent as their link and game", () => {
    const storage = memoryStorage();
    save(storage, standard, route, true);
    save(storage, { ...standard, mode: { kind: "tie-breaker" } }, ["0136"], false);
    save(storage, unlimited, ["0128", "0136"], true);

    const unsent = unsentTripResults(storage);

    expect(unsent.map((result) => result.item)).toMatchObject([
      { format: 1, kind: "trip", guesses: ["0128", "0136"], hints: 0 },
      { format: 1, kind: "trip", guesses: route, hints: 0 },
    ]);
    expect(unsent[0].key).not.toBe(unsent[1].key);
  });

  test("leave once answered, and the answer stays with the save as it's opened again", () => {
    const storage = memoryStorage();
    save(storage, standard, route, true);
    save(storage, unlimited, route, true);

    for (const result of unsentTripResults(storage)) {
      result.record(storage, () => answered("accepted"));
    }
    resumeTrip(storage, { graph, ordinal: 0 }, standard);
    save(storage, standard, route, true);

    expect(unsentTripResults(storage)).toEqual([]);
    expect(tripSendState(storage, 0, standard)).toEqual({ sent: { answer: "accepted" } });
  });

  test("come back for a link played anew, as a new game", () => {
    const storage = memoryStorage();
    save(storage, standard, route, true);
    unsentTripResults(storage)[0].record(storage, () => answered("accepted"));

    save(storage, standard, [], false);
    expect(unsentTripResults(storage)).toEqual([]);
    save(storage, standard, ["0128", "0136"], true);

    expect(unsentTripResults(storage).map((result) => result.item)).toMatchObject([
      { guesses: ["0128", "0136"] },
    ]);
  });
});
