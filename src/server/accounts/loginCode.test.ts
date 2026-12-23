import { describe, expect, test } from "bun:test";
import { api, DEC_20, TEST_SITE, testDeployment, testEnv, testSource } from "../testApi";
import { gameDataFrom } from "../gameData";
import { createWorker } from "../worker";
import type { DeliveryOutcome } from "./loginEmail";

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
type Server = ReturnType<typeof api>;

const askForCode = (
  { send }: Pick<Server, "send">,
  email: unknown,
  headers: Record<string, string> = {},
) =>
  send("POST", "/api/login/code", {
    body: JSON.stringify({ email }),
    headers: { Origin: TEST_SITE, ...headers },
  });

const stored = ({ sqlite }: Server) =>
  sqlite.query<Record<string, unknown>, []>("SELECT * FROM login_codes ORDER BY created_at").all();

/** Codes already sent to others, `count` of them at `sentAt`. */
function sendToOthers({ sqlite }: Server, count: number, sentAt: number, codeHash = "c") {
  const insert = sqlite.prepare(
    `INSERT INTO login_codes (login_hash, email_hash, code_hash, created_at, expires_at)
     VALUES (?, ?, ?, ?, ?)`,
  );
  for (let index = 0; index < count; index++) {
    insert.run(`${sentAt}-${index}`, `other-${sentAt}-${index}`, codeHash, sentAt, sentAt + 1);
  }
}

describe("POST /api/login/code", () => {
  test("sends eight digits to the normalised address and answers only with a login ID", async () => {
    const server = api();

    const response = await askForCode(server, " Ada@Example.com ");

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ loginId: expect.stringMatching(/^[\w-]{22}$/) });
    expect(server.mailbox.sent).toEqual([
      { to: "ada@example.com", code: expect.stringMatching(/^\d{8}$/) },
    ]);
  });

  test("stores neither the address, the code nor the login ID", async () => {
    const server = api();
    const { loginId } = (await (await askForCode(server, "ada@example.com")).json()) as {
      loginId: string;
    };

    const rows = JSON.stringify(stored(server));

    expect(rows).not.toContain("ada@");
    expect(rows).not.toContain(server.mailbox.sent[0]!.code);
    expect(rows).not.toContain(loginId);
  });

  test("answers alike, and does the same work, for an address with an account and one without", async () => {
    const seen = [];
    for (const email of ["ada@example.com", "nobody@example.com"]) {
      const server = api();
      await server.signIn("Ada");
      const queries: string[] = [];
      const db = {
        ...server.d1,
        prepare: (query: string) => {
          queries.push(query);
          return server.d1.prepare(query);
        },
      };
      const response = await server.worker.fetch(
        new Request(`${TEST_SITE}/api/login/code`, {
          method: "POST",
          headers: { Origin: TEST_SITE },
          body: JSON.stringify({ email }),
        }),
        testEnv(db),
      );
      const { loginId } = (await response.json()) as { loginId: string };
      seen.push({
        status: response.status,
        headers: [...response.headers],
        loginIdLength: loginId.length,
        queries,
        sent: server.mailbox.sent.length,
      });
    }
    expect(seen[0]!.queries.length).toBeGreaterThan(0);
    expect(seen[0]).toEqual(seen[1]!);
  });

  test.each(["ada", "ada@example.com,bo@example.com", "Ada <ada@example.com>", 7, undefined])(
    "refuses %p without sending or storing anything",
    async (email) => {
      const server = api();

      expect((await askForCode(server, email)).status).toBe(400);

      expect(server.mailbox.sent).toEqual([]);
      expect(stored(server)).toEqual([]);
    },
  );

  test("refuses a body over 1 KB", async () => {
    expect((await askForCode(api(), "a".repeat(1100))).status).toBe(413);
  });

  test("is closed without a way to send, storing nothing", async () => {
    const { d1, sqlite } = api();
    const closed = createWorker({
      clock: () => DEC_20,
      gameData: gameDataFrom(testSource()),
      deployment: testDeployment(),
    });
    for (const [path, body] of [
      ["/api/login/code", { email: "ada@example.com" }],
      ["/api/login/verify", { loginId: "x".repeat(22), code: "12345678" }],
      ["/api/account", { loginId: "x".repeat(22), username: "Ada", noticeDate: "2026-12-20" }],
    ] as const) {
      const response = await closed.fetch(
        new Request(`${TEST_SITE}${path}`, {
          method: "POST",
          headers: { Origin: TEST_SITE },
          body: JSON.stringify(body),
        }),
        testEnv(d1),
      );
      expect([path, response.status]).toEqual([path, 503]);
    }
    expect(sqlite.query("SELECT * FROM login_codes").all()).toEqual([]);
  });

  test("deletes codes over two days old", async () => {
    const server = api();
    sendToOthers(server, 3, DEC_20 - 2 * DAY - 1);

    await askForCode(server, "ada@example.com");

    expect(stored(server)).toHaveLength(1);
  });
});

describe("the caps on login codes", () => {
  test("are 5 an hour for one address, however it is typed, saying when to try again", async () => {
    const server = api();
    for (let sent = 0; sent < 5; sent++) {
      expect((await askForCode(server, "ada@example.com")).status).toBe(200);
      server.passTime(MINUTE);
    }

    const over = await askForCode(server, "ADA@example.com");

    expect(over.status).toBe(429);
    expect(over.headers.get("Retry-After")).toBe(String(55 * 60));
    expect((await askForCode(server, "bo@example.com")).status).toBe(200);
    server.passTime(55 * MINUTE);
    expect((await askForCode(server, "ada@example.com")).status).toBe(200);
    expect((await askForCode(server, "ada@example.com")).status).toBe(429);
  });

  test("are 10 a day for one address", async () => {
    const server = api();
    for (let sent = 0; sent < 10; sent++) {
      expect((await askForCode(server, "ada@example.com")).status).toBe(200);
      server.passTime(HOUR);
    }

    const over = await askForCode(server, "ada@example.com");

    expect(over.status).toBe(429);
    expect(over.headers.get("Retry-After")).toBe(String(14 * 3600));
    server.passTime(14 * HOUR);
    expect((await askForCode(server, "ada@example.com")).status).toBe(200);
  });

  test("hold when the requests come at once", async () => {
    const server = api();

    const responses = await Promise.all(
      Array.from({ length: 12 }, () => askForCode(server, "ada@example.com")),
    );

    expect(responses.filter(({ status }) => status === 200)).toHaveLength(5);
    expect(server.mailbox.sent).toHaveLength(5);
  });

  test.each([
    ["250 an hour", 249, DEC_20, 0],
    ["1,000 a day", 200, DEC_20 - 2 * HOUR, 799],
  ])("are %s for everyone", async (_cap, count, at, earlier) => {
    const server = api();
    sendToOthers(server, count, at);
    sendToOthers(server, earlier, DEC_20 - 5 * HOUR);

    expect((await askForCode(server, "ada@example.com")).status).toBe(200);
    expect((await askForCode(server, "bo@example.com")).status).toBe(503);
    expect(server.mailbox.sent).toHaveLength(1);
  });

  test("for everyone leave out codes that were never sent", async () => {
    const server = api();
    sendToOthers(server, 300, DEC_20, "");

    expect((await askForCode(server, "ada@example.com")).status).toBe(200);
  });
});

describe("a login code that couldn't be sent", () => {
  test.each([
    ["undeliverable", 422],
    ["refused", 503],
  ] as const)(
    "(%s) answers %d, is void, and counts for its address only",
    async (outcome, status) => {
      const server = api();
      server.mailbox.outcome = outcome;

      for (let tries = 0; tries < 5; tries++) {
        const response = await askForCode(server, "ada@example.com");
        expect(response.status).toBe(status);
        expect(await response.text()).toBe("");
      }

      expect(stored(server)).toHaveLength(5);
      for (const row of stored(server)) {
        expect(row).toMatchObject({ code_hash: "", used_at: DEC_20 });
      }
      server.mailbox.outcome = "sent";
      expect((await askForCode(server, "ada@example.com")).status).toBe(429);
    },
  );

  test("but may arrive counts, answers as sent, and works", async () => {
    const codes: string[] = [];
    const { d1, sqlite } = api();
    const worker = createWorker({
      clock: () => DEC_20,
      gameData: gameDataFrom(testSource()),
      deployment: testDeployment(async (_to, code): Promise<DeliveryOutcome> => {
        codes.push(code);
        return "unclear";
      }),
    });
    const post = (path: string, body: object) =>
      worker.fetch(
        new Request(`${TEST_SITE}${path}`, {
          method: "POST",
          headers: { Origin: TEST_SITE },
          body: JSON.stringify(body),
        }),
        testEnv(d1),
      );

    const response = await post("/api/login/code", { email: "ada@example.com" });

    expect(response.status).toBe(200);
    const { loginId } = (await response.json()) as { loginId: string };
    expect(
      sqlite.query("SELECT code_hash <> '' AS counts, used_at FROM login_codes").all(),
    ).toEqual([{ counts: 1, used_at: null }]);
    const verified = await post("/api/login/verify", { loginId, code: codes[0] });
    expect(verified.status).toBe(200);
  });
});

describe("the limit per IP address on asking for codes", () => {
  const from = (ip: string) => ({ "CF-Connecting-IP": ip });

  test("is 20 an hour, whatever the addresses", async () => {
    const server = api();
    for (let sent = 0; sent < 20; sent++) {
      const response = await askForCode(server, `ada${sent}@example.com`, from("203.0.113.1"));
      expect(response.status).toBe(200);
    }

    const over = await askForCode(server, "bo@example.com", from("203.0.113.1"));

    expect(over.status).toBe(429);
    expect(over.headers.get("Retry-After")).toBe("3600");
    expect(server.mailbox.sent).toHaveLength(20);
    expect((await askForCode(server, "bo@example.com", from("203.0.113.2"))).status).toBe(200);
    server.passTime(HOUR);
    expect((await askForCode(server, "bo@example.com", from("203.0.113.1"))).status).toBe(200);
  });
});
