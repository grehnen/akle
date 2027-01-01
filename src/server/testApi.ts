import type { DailyTripSource } from "../daily/loadDailyTrip";
import { ACCOUNT_HEADER } from "../api/accountContract";
import { PLAYER_ID_HEADER } from "../api/contract";
import { usernameKey } from "../engine/usernameKey";
import { migratedD1 } from "../testSupport/sqliteD1";
import { asWorkInProgress } from "../testSupport/workInProgress";
import type { Deployment } from "./accounts/deployment";
import type { DeliveryOutcome, LoginCodeDelivery } from "./accounts/loginEmail";
import { startSession } from "./accounts/sessions";
import { randomToken, sha256Hex } from "./crypto";
import type { D1Database } from "./d1";
import type { Env } from "./env";
import { type GameData, gameDataFrom } from "./gameData";
import { calendarDay } from "./player";
import type { Route } from "./route";
import { createWorker } from "./worker";

/** Noon UTC on 2026-12-20: trip #56 in Sweden, already #57 in the earliest time zone. */
export const DEC_20 = Date.UTC(2026, 11, 20, 12, 0);

/** Every scheduled trip in `testSource` runs from A to F, four kommuner apart. */
export const SCHEDULED_TRIPS = 100;

/**
 * A free-play trip on `testSource`'s graph: 0101 to 0105 along 0101–0102–0103–0104–0105
 * (distance 3: 0102, 0103, 0104), with 0191–0199 hanging off 0101, each a wasted guess. Its
 * kommuner have SCB-style codes, as a link payload needs.
 */
export const FREE_PLAY_PATH = ["0101", "0102", "0103", "0104", "0105"];
export const FREE_PLAY_WASTED = Array.from({ length: 9 }, (_, index) => `019${index + 1}`);

/** The first trip number of `testSource`'s second graph version, which isn't out on DEC_20. */
export const NEXT_VERSION_TRIP = 58;

/**
 * A hand-built world for replaying games: daily trips #1–#100 all run along the path
 * A–B–C–D–E–F (distance 4: B, C, D, E), and X1–X9 hang off A, each a wasted guess. Beside it
 * lies `FREE_PLAY_PATH` for free-play trips. A second graph version, the same world, starts at
 * `NEXT_VERSION_TRIP`.
 */
export function testSource(): DailyTripSource {
  const wasted = Array.from({ length: 9 }, (_, index) => `X${index + 1}`);
  const path = ["A", "B", "C", "D", "E", "F"];
  const versions = [
    { id: "test", startsAtTrip: 1 },
    { id: "test-next", startsAtTrip: NEXT_VERSION_TRIP },
  ];
  const kommuner = [...path, ...wasted, ...FREE_PLAY_PATH, ...FREE_PLAY_WASTED];
  const links = (line: string[], hanging: string[]) => [
    ...line.slice(1).map((code, index) => `${line[index]},${code},land`),
    ...hanging.map((code) => `${line[0]},${code},land`),
  ];
  let schedule = "trip,start,destination,n\n";
  for (let trip = 1; trip <= SCHEDULED_TRIPS; trip++) schedule += `${trip},A,F,4\n`;
  return {
    scheduleConfig: async () => ({
      epoch: "2026-10-26",
      seed: "test",
      cooldownDays: 30,
      cooldownDaysByGraphVersion: {},
      lanCooldownDays: 3,
      lanCooldownDaysByGraphVersion: {},
    }),
    scheduleChunk: async (chunk) => (chunk === 1 ? schedule : undefined),
    graphVersions: async () => versions,
    graphVersionFiles: async (id) => ({
      version: versions.find((version) => version.id === id) ?? versions[0],
      kommuner: "code,name\n" + kommuner.map((code) => `${code},${code}`).join("\n"),
      neighbors:
        "a,b,link\n" +
        [...links(path, wasted), ...links(FREE_PLAY_PATH, FREE_PLAY_WASTED)].join("\n"),
      shapes: { type: "FeatureCollection", features: [] },
    }),
  };
}

export const PLAYER_ID = "3f2b8c1e-7a4d-4e9f-b1c2-5d6e7f8a9b0c";
// SHA-256 of PLAYER_ID, worked out with `printf %s <id> | sha256sum`.
export const PLAYER_HASH = "9ef0d8ece16599940c60087dc8443fcfb973a5be652e2d680eef7c77cb7b59cb";

/** Where the tests' Worker is served. */
export const TEST_SITE = "https://akle.example";

/** The Worker's bindings over `db`. */
export const testEnv = (db: D1Database): Env => ({ DB: db });

/** The Worker over a fresh migrated database, the test world and a clock tests can move. */
export function api(
  startAt = DEC_20,
  gameData: GameData = gameDataFrom(testSource()),
  routes?: Route[],
) {
  const { d1, sqlite } = migratedD1();
  let now = startAt;
  /** The login codes sent, and what comes of sending the next ones. */
  const mailbox = {
    sent: [] as { to: string; code: string }[],
    outcome: "sent" as DeliveryOutcome,
  };
  const created = createWorker({
    clock: () => now,
    gameData,
    deployment: testDeployment(async (to, code) => {
      if (mailbox.outcome === "sent") mailbox.sent.push({ to, code });
      return mailbox.outcome;
    }),
    ...(routes && { routes }),
  });
  const worker: typeof created = {
    ...created,
    fetch: (request, env) =>
      asWorkInProgress(`${request.method} ${request.url}`, () => created.fetch(request, env)),
  };
  const get = (path: string, headers: Record<string, string> = {}) =>
    worker.fetch(new Request(`${TEST_SITE}${path}`, { headers }), testEnv(d1));
  const post = (path: string, body: BodyInit, headers: Record<string, string> = {}) =>
    worker.fetch(
      new Request(`${TEST_SITE}${path}`, {
        method: "POST",
        body,
        headers: { "Content-Type": "application/json", ...headers },
      }),
      testEnv(d1),
    );
  /** Any request, for the methods `get` and `post` don't cover. */
  const send = (
    method: string,
    path: string,
    { body, headers = {} }: { body?: BodyInit; headers?: Record<string, string> } = {},
  ) => worker.fetch(new Request(`${TEST_SITE}${path}`, { method, body, headers }), testEnv(d1));
  /** Sends results as a player, `PLAYER_ID` unless another is given. */
  const submit = (items: unknown[], playerId = PLAYER_ID) =>
    post("/api/results", JSON.stringify({ items }), { [PLAYER_ID_HEADER]: playerId });
  const passTime = (ms: number) => {
    now += ms;
  };
  /** Signs a new device in to the account with that username, which is created if there is none. */
  const signIn = (username = "Ada") => signedInDevice(d1, username, now);
  return { worker, get, post, send, submit, passTime, signIn, mailbox, sqlite, d1 };
}

/** Accounts served at `TEST_SITE`, with codes going to `deliver`; closed without it. */
export const testDeployment = (deliver?: LoginCodeDelivery["deliver"]): Deployment => ({
  site: (url) => (url.origin === TEST_SITE ? { origin: TEST_SITE, rpId: url.hostname } : undefined),
  loginDelivery: () => deliver && { deliver },
});

/** A device signed in to an account, set up in the database without going through a login. */
export interface SignedInDevice {
  id: string;
  username: string;
  /** The `id_hash` of the account's player. */
  playerHash: string;
  /** The `Cookie` header's value. */
  cookie: string;
  /** Headers for the game's own routes: the cookie and `Akle-Account`. */
  gameHeaders: Record<string, string>;
  /**
   * Headers for the account and friends routes: the cookie and `Origin`. Sync and device need
   * `Akle-Account` too, from `gameHeaders`.
   */
  accountHeaders: Record<string, string>;
}

async function signedInDevice(
  db: D1Database,
  username: string,
  now: number,
): Promise<SignedInDevice> {
  const key = usernameKey(username);
  let account = await db
    .prepare("SELECT id, player_hash FROM accounts WHERE username_key = ?1")
    .bind(key)
    .first<{ id: string; player_hash: string }>();
  if (!account) {
    account = { id: crypto.randomUUID(), player_hash: randomToken(32) };
    await db.batch([
      db
        .prepare("INSERT INTO players VALUES (?1, ?2, ?2, ?3)")
        .bind(account.player_hash, calendarDay(now), username),
      db
        .prepare(
          `INSERT INTO accounts (id, player_hash, email_hash, username_key, notice_date, created_at)
           VALUES (?1, ?2, ?3, ?4, '2026-12-20', ?5)`,
        )
        .bind(account.id, account.player_hash, await sha256Hex(`${key}@example.com`), key, now),
      // As a sign-up leaves it; delete the row for an account that hasn't been asked.
      db
        .prepare(
          `INSERT INTO profile_visibility (account_id, statistics, recent_trips, answered_at)
           VALUES (?1, 'friends', 'friends', ?2)`,
        )
        .bind(account.id, now),
    ]);
  }
  const { statements, cookie: setCookie } = await startSession(
    new Request(TEST_SITE),
    db,
    account.id,
    now,
  );
  await db.batch(statements);
  const cookie = setCookie.split(";")[0]!;
  return {
    id: account.id,
    username,
    playerHash: account.player_hash,
    cookie,
    gameHeaders: { Cookie: cookie, [ACCOUNT_HEADER]: account.id },
    accountHeaders: { Cookie: cookie, Origin: TEST_SITE },
  };
}
