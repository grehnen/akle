import { describe, expect, test } from "bun:test";
import { migratedD1 } from "../../testSupport/sqliteD1";
import { DEC_20 } from "../testApi";
import {
  type Deployment,
  localDeployment,
  previewDeployment,
  productionDeployment,
} from "./deployment";
import { localDelivery } from "./localDelivery";
import type { SendEmail } from "./loginEmail";

const SENDER = { address: "inloggning@mejl.example.net", name: "Åkle" };
const HOUR = 60 * 60 * 1000;

/** A `send_email` binding that keeps its messages, or throws `error`. */
function emailBinding(error?: unknown) {
  const messages: Parameters<SendEmail["send"]>[0][] = [];
  const binding: SendEmail = {
    async send(message) {
      if (error !== undefined) throw error;
      messages.push(message);
    },
  };
  return { binding, messages };
}

const siteOf = (deployment: Deployment, url: string) => deployment.site(new URL(url));

describe("the host accounts are served on", () => {
  const PREVIEW = "https://pr-12-akle.someone.workers.dev";

  test("is only the site itself in production", () => {
    const production = productionDeployment(null);
    expect(siteOf(production, "https://akle.grehn.net/api/account")).toEqual({
      origin: "https://akle.grehn.net",
      rpId: "akle.grehn.net",
    });
    for (const other of [
      "http://akle.grehn.net",
      "https://akle.grehn.net:8443",
      "https://akle.grehn.net.example.com",
      "https://x.akle.grehn.net",
      PREVIEW,
      "http://localhost:5173",
    ]) {
      expect(siteOf(production, other)).toBeUndefined();
    }
  });

  test("is only a PR's own host on a preview", () => {
    const preview = previewDeployment();
    expect(siteOf(preview, `${PREVIEW}/konto`)).toEqual({
      origin: PREVIEW,
      rpId: "pr-12-akle.someone.workers.dev",
    });
    for (const other of [
      "https://akle.grehn.net",
      "https://akle.someone.workers.dev",
      "https://pr-12.example.com",
      "https://pr-12.someone.workers.dev.example.com",
      "http://localhost:5173",
    ]) {
      expect(siteOf(preview, other)).toBeUndefined();
    }
  });

  test("is only localhost, on any port, on the dev server", () => {
    const local = localDeployment();
    expect(siteOf(local, "http://localhost:5174/konto")).toEqual({
      origin: "http://localhost:5174",
      rpId: "localhost",
    });
    expect(siteOf(local, "https://akle.grehn.net")).toBeUndefined();
    expect(siteOf(local, PREVIEW)).toBeUndefined();
  });
});

describe("login codes in production", () => {
  const { d1 } = migratedD1();

  test("can't be sent without a sender or without the binding", () => {
    const { binding } = emailBinding();
    expect(productionDeployment(null).loginDelivery({ DB: d1, EMAIL: binding }, 0)).toBeUndefined();
    expect(productionDeployment(SENDER).loginDelivery({ DB: d1 }, 0)).toBeUndefined();
  });

  test("are emailed, with the code spaced in the subject and the text", async () => {
    const { binding, messages } = emailBinding();
    const delivery = productionDeployment(SENDER).loginDelivery({ DB: d1, EMAIL: binding }, 0);

    expect(await delivery!.deliver("ada@example.com", "12345678")).toBe("sent");

    expect(messages).toHaveLength(1);
    const [message] = messages;
    expect(message).toMatchObject({
      to: "ada@example.com",
      from: { email: SENDER.address, name: "Åkle" },
      subject: "Din kod till Åkle: 1234 5678",
    });
    expect(message!.text).toContain("Den gäller i 10 minuter.");
    expect(message!.html).toContain("1234 5678");
    expect(message!.html).not.toMatch(/<img|<a |https?:/);
  });

  test.each([
    ["E_RECIPIENT_SUPPRESSED", "undeliverable"],
    ["E_RECIPIENT_NOT_ALLOWED", "undeliverable"],
    ["E_VALIDATION_ERROR", "refused"],
    ["E_FIELD_MISSING", "refused"],
    ["E_SENDER_NOT_VERIFIED", "refused"],
    ["E_SENDER_DOMAIN_NOT_AVAILABLE", "refused"],
    ["E_EMAIL_SENDING_NOT_READY", "refused"],
    ["E_RECIPIENT_PLAN_RESTRICTED", "refused"],
    ["E_ACCOUNT_SUSPENDED", "refused"],
    ["E_RATE_LIMIT_EXCEEDED", "refused"],
    ["E_DAILY_LIMIT_EXCEEDED", "refused"],
    ["E_DELIVERY_FAILED", "unclear"],
    ["E_INTERNAL_SERVER_ERROR", "unclear"],
    [undefined, "unclear"],
  ] as const)("answer %p from the email service with %p", async (code, outcome) => {
    const { binding } = emailBinding(Object.assign(new Error("no"), { code }));
    const delivery = productionDeployment(SENDER).loginDelivery({ DB: d1, EMAIL: binding }, 0);

    expect(await delivery!.deliver("ada@example.com", "12345678")).toBe(outcome);
  });

  test("are certainly not sent when the binding refuses the message itself", async () => {
    const { binding } = emailBinding(new TypeError("no"));
    const delivery = productionDeployment(SENDER).loginDelivery({ DB: d1, EMAIL: binding }, 0);

    expect(await delivery!.deliver("ada@example.com", "12345678")).toBe("refused");
  });
});

describe("login codes on a preview", () => {
  test("are kept in its database without the address, for about an hour", async () => {
    const { d1, sqlite } = migratedD1();
    const deliver = (code: string, now: number) =>
      previewDeployment().loginDelivery({ DB: d1 }, now)!.deliver("ada@example.com", code);
    const kept = () => sqlite.query("SELECT * FROM preview_login_outbox ORDER BY sent_at").all();

    expect(await deliver("11111111", DEC_20)).toBe("sent");
    await deliver("22222222", DEC_20 + HOUR);
    expect(kept()).toEqual([
      { code: "11111111", sent_at: DEC_20 },
      { code: "22222222", sent_at: DEC_20 + HOUR },
    ]);

    await deliver("33333333", DEC_20 + HOUR + 1);
    expect(kept()).toEqual([
      { code: "22222222", sent_at: DEC_20 + HOUR },
      { code: "33333333", sent_at: DEC_20 + HOUR + 1 },
    ]);
  });

  test("have no table in the schema the migrations make", () => {
    const { sqlite } = migratedD1();
    expect(sqlite.query("SELECT name FROM sqlite_schema WHERE name LIKE 'preview%'").all()).toEqual(
      [],
    );
  });
});

test("the dev server prints a login code, marked as a stand-in, without the address", async () => {
  const printed: string[] = [];

  await localDelivery((line) => printed.push(line)).deliver("ada@example.com", "12345678");

  expect(printed).toEqual(["[akle-login-stand-in] Login code: 1234 5678"]);
});
