import { expect, test } from "bun:test";
import { memoryStorage } from "../progress/storage";
import { accountsShown } from "./accountsShown";

const SENDER = { address: "inloggning@mejl.example.net", name: "Åkle" };

test("accounts stay hidden while no sender is set", () => {
  expect(accountsShown(memoryStorage(), null)).toBe(false);
});

test("accounts show once a sender is set", () => {
  expect(accountsShown(memoryStorage(), SENDER)).toBe(true);
});

test("accounts still show on a signed-in device after they are closed again", () => {
  const storage = memoryStorage();
  storage.setItem("akle:account", '{"id":"a"}');

  expect(accountsShown(storage, null)).toBe(true);
});
