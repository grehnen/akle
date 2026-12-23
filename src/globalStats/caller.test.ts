import { describe, expect, test } from "bun:test";
import { memoryStorage } from "../progress/storage";
import { callerHeader, isAccountCaller, readCaller } from "./caller";
import { joinGlobalStats } from "./playerId";

const PLAYER_ID = "3f2b8c1e-7a4d-4e9f-b1c2-5d6e7f8a9b0c";
const ACCOUNT = { id: "acc-1", username: "Ada", historyRevision: 3 };

function device(contents: Record<string, unknown>) {
  const storage = memoryStorage();
  for (const [key, value] of Object.entries(contents)) storage.setItem(key, JSON.stringify(value));
  return storage;
}

const headerFrom = (storage: ReturnType<typeof device>) => {
  const caller = readCaller(storage);
  return caller && callerHeader(caller);
};

describe("who the device calls as", () => {
  test("nobody, until the player joins or signs in", () => {
    expect(readCaller(device({}))).toBeUndefined();
  });

  test("the player, once joined", () => {
    const storage = device({ "akle:player": PLAYER_ID });
    expect(headerFrom(storage)).toEqual(["Akle-Player-Id", PLAYER_ID]);
    expect(isAccountCaller(readCaller(storage))).toBe(false);
  });

  test("the account, once signed in, also when an old tab has left a player ID beside it", () => {
    const storage = device({ "akle:player": PLAYER_ID, "akle:account": ACCOUNT });
    expect(headerFrom(storage)).toEqual(["Akle-Account", "acc-1"]);
    expect(isAccountCaller(readCaller(storage))).toBe(true);
  });

  test("the player, when what's kept as the account can't be one", () => {
    const storage = device({ "akle:player": PLAYER_ID, "akle:account": { username: "Ada" } });
    expect(headerFrom(storage)).toEqual(["Akle-Player-Id", PLAYER_ID]);
  });
});

describe("Gå med", () => {
  test("refuses on a signed-in device, which has joined by its account", () => {
    const storage = device({ "akle:account": ACCOUNT });
    expect(joinGlobalStats(storage)).toBeUndefined();
    expect(storage.getItem("akle:player")).toBeNull();
  });
});
