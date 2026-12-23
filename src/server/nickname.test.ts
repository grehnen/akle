import { describe, expect, test } from "bun:test";
import { MAX_NICKNAME_BODY_BYTES, PLAYER_ID_HEADER } from "../api/contract";
import { encodeLinkPayload, type LinkedTrip } from "../freePlay/linkPayload";
import { api, DEC_20, PLAYER_HASH, PLAYER_ID } from "./testApi";

const OTHER_PLAYER_ID = "0b9a8f7e-6d5c-4b2a-9e4f-d7a1e8c2b3f4";
const DAY = 24 * 60 * 60 * 1000;

const THERE: LinkedTrip = { start: "0101", destination: "0105", mode: { kind: "standard" } };
const BACK: LinkedTrip = { start: "0105", destination: "0101", mode: { kind: "standard" } };
const ROUTE = ["0102", "0103", "0104"];
const TRIP_LINK = encodeLinkPayload({ versionOrdinal: 0, trips: [THERE] });
const ITINERARY_LINK = encodeLinkPayload({ versionOrdinal: 0, trips: [THERE, BACK] });

/** A trip and an itinerary, each with a board of its own. */
const ON_TWO_BOARDS = [
  { format: 1, kind: "trip", link: TRIP_LINK, guesses: ROUTE, hints: 0 },
  {
    format: 1,
    kind: "itinerary",
    link: ITINERARY_LINK,
    trips: [
      { guesses: ROUTE, hints: 0, startedAt: DEC_20 - 60_000 },
      { guesses: [...ROUTE].reverse(), hints: 0, startedAt: DEC_20 - 30_000 },
    ],
  },
];

type Api = ReturnType<typeof api>;

const putNickname = (send: Api["send"], nickname: unknown, playerId = PLAYER_ID) =>
  send("PUT", "/api/player/nickname", {
    body: JSON.stringify({ nickname }),
    headers: { "Content-Type": "application/json", [PLAYER_ID_HEADER]: playerId },
  });

const deleteNickname = (send: Api["send"], playerId = PLAYER_ID) =>
  send("DELETE", "/api/player/nickname", { headers: { [PLAYER_ID_HEADER]: playerId } });

const storedPlayers = (sqlite: Api["sqlite"]) => sqlite.query("SELECT * FROM players").all();

/** The names on the trip and the itinerary board, as `playerId` sees them, with their own. */
async function namesOnBoards(get: Api["get"], playerId = PLAYER_ID) {
  const boards = await Promise.all(
    [`/api/boards/trip/${TRIP_LINK}`, `/api/boards/itinerary/${ITINERARY_LINK}`].map(async (path) =>
      (await get(path, { [PLAYER_ID_HEADER]: playerId })).json(),
    ),
  );
  return boards.map((board) => ({
    rows: board.rows.map((row: { name: string | null }) => row.name),
    own: board.own?.name ?? null,
    nickname: board.nickname,
  }));
}

describe("PUT /api/player/nickname", () => {
  test("saves the cleaned name and answers with it", async () => {
    const { submit, send, sqlite } = api();
    await submit(ON_TWO_BOARDS);

    const response = await putNickname(send, "  Snabb \u200B  Älg\u00A07 ");

    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(await response.json()).toEqual({ nickname: "Snabb Älg 7" });
    expect(storedPlayers(sqlite)).toEqual([
      {
        id_hash: PLAYER_HASH,
        first_seen: "2026-12-20",
        last_seen: "2026-12-20",
        nickname: "Snabb Älg 7",
      },
    ]);
  });

  test("makes a player of an ID the server doesn't know, seen today", async () => {
    const { send, sqlite, passTime } = api();
    passTime(DAY);

    expect((await putNickname(send, "NyfikenFjällräv42")).status).toBe(200);

    expect(storedPlayers(sqlite)).toEqual([
      {
        id_hash: PLAYER_HASH,
        first_seen: "2026-12-21",
        last_seen: "2026-12-21",
        nickname: "NyfikenFjällräv42",
      },
    ]);
  });

  test("keeps a known player's first seen and marks them seen today", async () => {
    const { submit, send, sqlite, passTime } = api();
    await submit(ON_TWO_BOARDS);
    passTime(DAY);

    await putNickname(send, "SnabbÄlg7");

    expect(storedPlayers(sqlite)).toEqual([
      {
        id_hash: PLAYER_HASH,
        first_seen: "2026-12-20",
        last_seen: "2026-12-21",
        nickname: "SnabbÄlg7",
      },
    ]);
  });

  test("shows the name on every board the player has a row on, and renames them on a change", async () => {
    const { submit, send, get } = api();
    await submit(ON_TWO_BOARDS);
    await submit(ON_TWO_BOARDS, OTHER_PLAYER_ID);

    await putNickname(send, "SnabbÄlg7");

    const named = { rows: ["SnabbÄlg7", null], own: "SnabbÄlg7", nickname: "SnabbÄlg7" };
    expect(await namesOnBoards(get)).toEqual([named, named]);

    await putNickname(send, "NyfikenFjällräv42");

    const renamed = {
      rows: ["NyfikenFjällräv42", null],
      own: "NyfikenFjällräv42",
      nickname: "NyfikenFjällräv42",
    };
    expect(await namesOnBoards(get)).toEqual([renamed, renamed]);
    const seenByOther = { rows: ["NyfikenFjällräv42", null], own: null, nickname: null };
    expect(await namesOnBoards(get, OTHER_PLAYER_ID)).toEqual([seenByOther, seenByOther]);
  });

  test("is part of the player's export", async () => {
    const { send, get } = api();
    await putNickname(send, "SnabbÄlg7");

    const exported = await (await get("/api/player", { [PLAYER_ID_HEADER]: PLAYER_ID })).json();

    expect(exported.player.nickname).toBe("SnabbÄlg7");
  });

  test.each([
    ["too short", "Å"],
    ["too long", "a".repeat(25)],
    ["only invisible characters and spaces", " \u200B\u200E "],
    ["punctuation", "O'Brien"],
    ["markup", "<b>Älg</b>"],
    ["Cyrillic letters, which the blocklist couldn't check", "Дмитрий"],
  ])("refuses a name against the rules (%s) with 400, storing nothing", async (_, nickname) => {
    const { send, sqlite } = api();

    expect((await putNickname(send, nickname)).status).toBe(400);
    expect(storedPlayers(sqlite)).toEqual([]);
  });

  test.each([
    ["a blocked word", "Fitta"],
    ["a blocked word in a CamelCase name", "SnabbKuk7"],
    ["leetspeak and separators", "f-u_c k"],
    ["leetspeak", "Sh1t-Älg"],
  ])("refuses %s with 422, keeping the saved name", async (_, nickname) => {
    const { submit, send, get } = api();
    await submit(ON_TWO_BOARDS);
    await putNickname(send, "SnabbÄlg7");

    expect((await putNickname(send, nickname)).status).toBe(422);

    const named = { rows: ["SnabbÄlg7"], own: "SnabbÄlg7", nickname: "SnabbÄlg7" };
    expect(await namesOnBoards(get)).toEqual([named, named]);
  });

  test.each([
    ["not JSON", "{nickname"],
    ["not an object", JSON.stringify("SnabbÄlg7")],
    ["null", "null"],
    ["no nickname", JSON.stringify({ name: "SnabbÄlg7" })],
    ["a nickname that isn't a string", JSON.stringify({ nickname: 7 })],
    ["empty", ""],
  ])("refuses a body that is %s with 400", async (_, body) => {
    const { send, sqlite } = api();

    const response = await send("PUT", "/api/player/nickname", {
      body,
      headers: { [PLAYER_ID_HEADER]: PLAYER_ID },
    });

    expect(response.status).toBe(400);
    expect(storedPlayers(sqlite)).toEqual([]);
  });

  test("refuses a body over the cap with 413, before reading it", async () => {
    const { send } = api();
    const padding = " ".repeat(MAX_NICKNAME_BODY_BYTES);

    const response = await send("PUT", "/api/player/nickname", {
      body: `{"nickname": "SnabbÄlg7"${padding}}`,
      headers: { [PLAYER_ID_HEADER]: PLAYER_ID },
    });

    expect(response.status).toBe(413);
  });

  test("needs a player ID", async () => {
    const { send } = api();

    const response = await send("PUT", "/api/player/nickname", {
      body: JSON.stringify({ nickname: "SnabbÄlg7" }),
    });

    expect(response.status).toBe(400);
  });
});

describe("a Smeknamn that is an account's username", () => {
  test.each(["Snabb Älg", "snabbälg", "SNABB-ÄLG"])("is refused as taken: %p", async (typed) => {
    const { signIn, send, sqlite } = api();
    await signIn("SnabbÄlg");
    const before = storedPlayers(sqlite);

    expect((await putNickname(send, typed)).status).toBe(409);

    expect(storedPlayers(sqlite)).toEqual(before);
  });

  test.each(["Ada 😀\u200D", "Ada 😀\u{E0061}"])(
    "is refused with an invisible character added: %j",
    async (lookalike) => {
      const { signIn, send } = api();
      await signIn("Ada 😀");

      expect((await putNickname(send, lookalike)).status).toBe(409);
    },
  );

  test("stays with a player who had it first, until they save another", async () => {
    const { signIn, send, get } = api();
    await putNickname(send, "SnabbÄlg");
    await signIn("SnabbÄlg");

    expect((await putNickname(send, "SnabbÄlg")).status).toBe(409);
    expect((await namesOnBoards(get)).map((board) => board.nickname)).toEqual([
      "SnabbÄlg",
      "SnabbÄlg",
    ]);

    expect((await putNickname(send, "Ada")).status).toBe(200);
  });
});

describe("DELETE /api/player/nickname", () => {
  test("clears the name: every board shows the player as Anonym again", async () => {
    const { submit, send, get, sqlite } = api();
    await submit(ON_TWO_BOARDS);
    await putNickname(send, "SnabbÄlg7");

    const response = await deleteNickname(send);

    expect(response.status).toBe(204);
    const anonymous = { rows: [null], own: null, nickname: null };
    expect(await namesOnBoards(get)).toEqual([anonymous, anonymous]);
    expect(storedPlayers(sqlite)).toEqual([
      { id_hash: PLAYER_HASH, first_seen: "2026-12-20", last_seen: "2026-12-20", nickname: null },
    ]);
  });

  test("answers an unknown ID as done, creating no row", async () => {
    const { send, sqlite } = api();

    expect((await deleteNickname(send)).status).toBe(204);
    expect(storedPlayers(sqlite)).toEqual([]);
  });

  test("needs a player ID", async () => {
    const { send } = api();

    expect((await send("DELETE", "/api/player/nickname")).status).toBe(400);
  });
});

describe("a board's nickname", () => {
  test("is null without a player ID, or for an ID the server doesn't know", async () => {
    const { submit, send, get } = api();
    await submit(ON_TWO_BOARDS);
    await putNickname(send, "SnabbÄlg7");

    const anonymous = await (await get(`/api/boards/trip/${TRIP_LINK}`)).json();
    const unknown = await namesOnBoards(get, OTHER_PLAYER_ID);

    expect(anonymous).toMatchObject({ own: null, nickname: null });
    expect(unknown.map((board) => board.nickname)).toEqual([null, null]);
  });

  test("is the caller's saved name, even on a board they have no row on", async () => {
    const { send, get } = api();
    await putNickname(send, "SnabbÄlg7");

    const board = await (
      await get(`/api/boards/trip/${TRIP_LINK}`, { [PLAYER_ID_HEADER]: PLAYER_ID })
    ).json();

    expect(board).toEqual({ players: 0, rows: [], own: null, nickname: "SnabbÄlg7" });
  });
});
