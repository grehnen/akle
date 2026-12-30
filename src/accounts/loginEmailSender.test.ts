import { expect, test } from "bun:test";
import { emailBindingSender, LOGIN_EMAIL_SENDER } from "./loginEmailSender";

const SENDER = { address: "inloggning@mejl.example.net", name: "Åkle" };

test("the sender is unset, or on a subdomain of grehn.net and never the domain itself", () => {
  // Spam reports about login codes could count against the other mail sent from the apex.
  expect(LOGIN_EMAIL_SENDER?.address ?? "a@sub.grehn.net").toMatch(
    /^[a-z0-9.-]+@([a-z0-9-]+\.)+grehn\.net$/,
  );
});

test("production gets the email binding only once the sender is set", () => {
  expect(emailBindingSender(false, null)).toBeUndefined();
  expect(emailBindingSender(false, SENDER)).toEqual(SENDER);
});

test("a preview never gets the email binding", () => {
  expect(emailBindingSender(true, SENDER)).toBeUndefined();
});
