import { describe, expect, test } from "bun:test";
import { PLAYER_ID_HEADER } from "../api/contract";
import { encodeLinkPayload, type ModeSetting } from "../freePlay/linkPayload";
import { api, DEC_20, FREE_PLAY_WASTED as WASTED, PLAYER_ID } from "./testApi";

const OTHER_PLAYER_ID = "0b9a8f7e-6d5c-4b2a-9e4f-d7a1e8c2b3f4";

/** The trip link payload of 0101 → 0105 in `mode` on the first graph version. */
const linkOf = (mode: ModeSetting = { kind: "standard" }, versionOrdinal = 0) =>
  encodeLinkPayload({
    versionOrdinal,
    trips: [{ start: "0101", destination: "0105", mode }],
  });

const ROUTE = ["0102", "0103", "0104"];

/** A free-play trip item as the app sends it: the link and the game, never its outcome. */
const tripItem = (
  guesses: string[],
  {
    mode = { kind: "standard" } as ModeSetting,
    link = linkOf(mode),
    hints = 0,
    ...stamps
  }: {
    mode?: ModeSetting;
    link?: string;
    hints?: number;
    givenUp?: boolean;
    startedAt?: number;
    wonAt?: number;
    guessedAt?: number[];
    endedAt?: number;
  } = {},
) => ({ format: 1, kind: "trip", link, guesses, hints, ...stamps });

/** A player ID per number, so a test can field many players. */
const playerNumber = (number: number) =>
  `00000000-0000-4000-8000-${String(number).padStart(12, "0")}`;

describe("POST /api/results with a free-play trip", () => {
  test("replays a won game and ranks it on its link's board", async () => {
    const { submit, get } = api();

    const response = await submit([tripItem([...ROUTE.slice(0, 2), WASTED[0], ROUTE[2]])]);

    expect(await response.json()).toEqual({ answers: ["accepted"] });
    const board = await (
      await get(`/api/boards/trip/${linkOf()}`, { [PLAYER_ID_HEADER]: PLAYER_ID })
    ).json();
    expect(board.players).toBe(1);
    expect(board.rows).toEqual([
      {
        rank: 1,
        name: null,
        you: true,
        won: true,
        perfect: false,
        extra: 1,
        away: null,
        givenUp: false,
        hintsUsed: 0,
        timeouts: 0,
        score: 1,
        time: null,
      },
    ]);
    expect(board.own).toEqual(board.rows[0]);
  });
});

export { DEC_20, OTHER_PLAYER_ID, playerNumber };
