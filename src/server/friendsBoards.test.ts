import { describe, expect, test } from "bun:test";
import { PLAYER_ID_HEADER } from "../api/contract";
import { dailyPool, itineraryPool, type RankedPool, tripPool } from "../testSupport/gamesByRank";
import { api, PLAYER_ID, type SignedInDevice } from "./testApi";

type Server = ReturnType<typeof api>;
type Row = { rank: number; name: string | null; you: boolean };
type Board = { players: number; rows: Row[]; own: Row | null; nickname: string | null };

const POOLS: [string, RankedPool][] = [
  ["daily", dailyPool(50)],
  ["trip", tripPool()],
  ["itinerary", itineraryPool()],
];

const boardAt = async ({ get }: Server, path: string, headers: Record<string, string> = {}) =>
  (await (await get(path, headers)).json()) as Board;

const play = ({ post }: Server, device: SignedInDevice, item: unknown) =>
  post("/api/results", JSON.stringify({ items: [item] }), device.gameHeaders);

async function befriend(server: Server, one: SignedInDevice, other: SignedInDevice) {
  for (const [from, to] of [
    [one, other],
    [other, one],
  ] as const) {
    const body = JSON.stringify({ username: to.username });
    await server.post("/api/friends/requests", body, from.accountHeaders);
  }
}

async function unfriend(server: Server, device: SignedInDevice, username: string) {
  const response = await server.get("/api/friends", { Cookie: device.cookie });
  const { friends } = (await response.json()) as { friends: { id: string; username: string }[] };
  const { id } = friends.find((friend) => friend.username === username)!;
  await server.send("DELETE", `/api/friends/${id}`, { headers: device.accountHeaders });
}

const places = ({ rows }: Board) => rows.map(({ rank, name }) => [rank, name]);

/**
 * Ada with friends Bo, Cy and Di, who hasn't played. From the best: Eve (nobody's friend), Bo, a
 * player without an account, Ada, Cy level with her where the board has ties, and Flo, who is
 * Bo's friend only and has asked Ada.
 */
async function played(pool: RankedPool) {
  const server = api();
  const signIn = (name: string) => server.signIn(name);
  const [ada, bo, cy, di] = [
    await signIn("Ada"),
    await signIn("Bo"),
    await signIn("Cy"),
    await signIn("Di"),
  ];
  const [eve, flo] = [await signIn("Eve"), await signIn("Flo")];
  for (const friend of [bo, cy, di]) await befriend(server, ada, friend);
  await befriend(server, bo, flo);
  await server.post(
    "/api/friends/requests",
    JSON.stringify({ username: "Ada" }),
    flo.accountHeaders,
  );
  const from = (index: number) => pool.ladder.at(index)![0];
  await play(server, eve, from(-1));
  await play(server, bo, from(-2));
  await server.submit([from(-3)]);
  await play(server, ada, from(-4));
  server.passTime(1000);
  await play(server, cy, from(-4));
  await play(server, flo, from(-5));
  return { server, ada, bo, cy, di, eve, flo };
}

describe.each(POOLS)("the %s board among friends", (kind, pool) => {
  const friendsBoard = `${pool.board}/friends`;
  // The daily board ranks equal results by when they came; the others let them tie.
  const cysRank = kind === "daily" ? 3 : 2;

  test("ranks and counts the caller and their friends, and nobody else", async () => {
    const { server, ada } = await played(pool);

    for (const path of [friendsBoard, `${friendsBoard}/all`]) {
      const board = await boardAt(server, path, ada.gameHeaders);
      expect(places(board)).toEqual([
        [1, "Bo"],
        [2, "Ada"],
        [cysRank, "Cy"],
      ]);
      expect(board.players).toBe(3);
      expect(board.own).toEqual(board.rows[1]!);
      expect(board.rows.map(({ you }) => you)).toEqual([false, true, false]);
      expect(board.nickname).toBe("Ada");
    }
  });

  test("is each caller's own", async () => {
    const { server, bo, di, eve, flo } = await played(pool);

    expect(places(await boardAt(server, friendsBoard, bo.gameHeaders))).toEqual([
      [1, "Bo"],
      [2, "Ada"],
      [3, "Flo"],
    ]);
    // Asking isn't enough to see Ada, or to be seen by her.
    expect(places(await boardAt(server, friendsBoard, flo.gameHeaders))).toEqual([
      [1, "Bo"],
      [2, "Flo"],
    ]);
    expect(places(await boardAt(server, friendsBoard, eve.gameHeaders))).toEqual([[1, "Eve"]]);
    const dis = await boardAt(server, friendsBoard, di.gameHeaders);
    expect(places(dis)).toEqual([[1, "Ada"]]);
    expect(dis).toMatchObject({ players: 1, own: null, nickname: "Di" });
  });

  test("leaves a friend out as soon as the friendship ends", async () => {
    const { server, ada, bo } = await played(pool);

    await unfriend(server, bo, "Ada");

    expect(places(await boardAt(server, friendsBoard, ada.gameHeaders))).toEqual([
      [1, "Ada"],
      [cysRank - 1, "Cy"],
    ]);
    expect(places(await boardAt(server, friendsBoard, bo.gameHeaders))).toEqual([
      [1, "Bo"],
      [2, "Flo"],
    ]);
  });

  test("can only be read by a signed-in account, for itself", async () => {
    const { server, ada, bo } = await played(pool);
    const strangers: Record<string, string>[] = [
      {},
      { [PLAYER_ID_HEADER]: PLAYER_ID },
      { Cookie: ada.cookie },
      { ...ada.gameHeaders, Cookie: "" },
      { ...ada.gameHeaders, Cookie: bo.cookie },
    ];
    for (const headers of strangers) {
      for (const path of [friendsBoard, `${friendsBoard}/all`]) {
        const response = await server.get(path, headers);
        expect([response.status, await response.text()]).toEqual([401, ""]);
      }
    }
  });

  test("changes nothing on the board for everyone, whoever reads it", async () => {
    const { server, ada } = await played(pool);
    const device = { [PLAYER_ID_HEADER]: PLAYER_ID };
    const read = () =>
      Promise.all(
        [{}, device, ada.gameHeaders].map(async (headers) => [
          await boardAt(server, pool.board, headers),
          await boardAt(server, `${pool.board}/all`, headers),
        ]),
      );

    const withFriends = await read();

    const adasRank = 4;
    const floIsLast = 6;
    for (const board of withFriends.flat()) {
      expect(board.players).toBe(6);
      expect(places(board)).toEqual([
        [1, "Eve"],
        [2, "Bo"],
        [3, null],
        [adasRank, "Ada"],
        [adasRank + cysRank - 2, "Cy"],
        [floIsLast, "Flo"],
      ]);
    }
    expect(withFriends.map(([board]) => board!.own?.rank)).toEqual([undefined, 3, adasRank]);
    server.sqlite.run("DELETE FROM friendships");
    expect(await read()).toEqual(withFriends);
  });
});

test("the caller's rank among friends counts past the rows shown", async () => {
  const server = api();
  const pool = tripPool();
  const ada = await server.signIn("Ada");
  await play(server, ada, pool.ladder[0]![0]);
  for (let index = 0; index < 22; index++) {
    const friend = await server.signIn(`Friend ${index}`);
    await befriend(server, ada, friend);
    await play(server, friend, pool.ladder.at(-1)![0]);
    await play(server, await server.signIn(`Other ${index}`), pool.ladder.at(-1)![0]);
  }

  const board = await boardAt(server, `${pool.board}/friends`, ada.gameHeaders);

  expect(board.rows).toHaveLength(20);
  expect(board).toMatchObject({ players: 23, own: { rank: 23, name: "Ada" } });
  const all = await boardAt(server, `${pool.board}/friends/all`, ada.gameHeaders);
  expect(all.rows).toHaveLength(23);
  expect(all.rows.every(({ name }) => !name?.startsWith("Other"))).toBe(true);
});

test("a friends board that isn't a board is a 404", async () => {
  const server = api();
  const { gameHeaders } = await server.signIn();
  for (const path of ["daily/0/friends", "trip/nonsense/friends", "daily/50/friends/more"]) {
    expect((await server.get(`/api/boards/${path}`, gameHeaders)).status).toBe(404);
  }
});
