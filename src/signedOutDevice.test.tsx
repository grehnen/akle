import { describe, expect, test } from "bun:test";
import { type KeyValueStorage, memoryStorage } from "./progress/storage";
import { api, PLAYER_ID } from "./server/testApi";
import { buttonNamed, recordingFetch, setUpAppPage } from "./testSupport/appPage";

// A device without an account must send and store exactly what it did before accounts came.

const { openTab, click, play, comeBackOnline, tellOtherTabs } = await setUpAppPage();

const PERFECT = ["B", "C", "D", "E"];
const earlier = { won: true, extra: 0, perfect: true, hintsUsed: 0, emojiLine: "✅✅✅✅" };

/** Everything on the device, by key. */
function recordingStorage() {
  const contents = new Map<string, string>();
  const storage: KeyValueStorage = {
    getItem: (key) => contents.get(key) ?? null,
    setItem: (key, value) => void contents.set(key, value),
    removeItem: (key) => void contents.delete(key),
  };
  const stored = () =>
    Object.fromEntries([...contents].map(([key, text]) => [key, JSON.parse(text)]));
  return { storage, stored };
}

describe("a device that never joined", () => {
  test("sends nothing on load, on a finish or on coming online, and stores only its game", async () => {
    const recorder = recordingFetch(api());
    const { storage, stored } = recordingStorage();
    storage.setItem("akle:history", JSON.stringify({ 50: earlier }));

    const tab = await openTab(storage, recorder.fetch);
    await play(tab, PERFECT);
    await comeBackOnline();

    expect(recorder.requests).toEqual([]);
    expect(stored()).toEqual({
      "akle:history": { 50: earlier, 56: earlier },
      "akle:game": { tripNumber: 56, guesses: PERFECT },
    });
  });
});

test("without an account, a finish in one tab leaves the game in another as it was", async () => {
  const { storage } = recordingStorage();
  const recorder = recordingFetch(api());
  const other = await openTab(storage, recorder.fetch);
  await play(await openTab(storage, recorder.fetch), PERFECT);

  await tellOtherTabs("akle:history");

  expect(other.querySelector<HTMLInputElement>("#guess-input")?.disabled).toBe(false);
});

describe("Gå med", () => {
  test("shows the player as joined for now, even where the browser can't keep the ID", async () => {
    const { storage } = recordingStorage();
    const tab = await openTab(storage, recordingFetch(api()).fetch);
    await play(tab, PERFECT);
    await click(buttonNamed(tab, "Global statistik"));
    storage.setItem = () => {
      throw new Error("QuotaExceededError");
    };

    await click(buttonNamed(tab, "Gå med"));

    expect(tab.querySelector(".join-card")).toBeNull();
  });
});

describe("a joined player without an account", () => {
  test("sends the same requests as ever on load, on a finish and in the board view", async () => {
    const recorder = recordingFetch(api());
    const { storage, stored } = recordingStorage();
    storage.setItem("akle:player", JSON.stringify(PLAYER_ID));
    storage.setItem("akle:history", JSON.stringify({ 50: earlier }));
    const player = { "akle-player-id": PLAYER_ID };
    const results = (items: unknown[]) => ({
      method: "POST",
      path: "/api/results",
      headers: { ...player, "content-type": "application/json" },
      body: { items },
    });
    const read = (path: string, headers: Record<string, string> = player) => ({
      method: "GET",
      path,
      headers,
      body: undefined,
    });

    const tab = await openTab(storage, recorder.fetch);
    await play(tab, PERFECT);
    await click(buttonNamed(tab, "Global statistik"));
    await click(buttonNamed(tab, "Topplista"));

    expect(recorder.requests).toEqual([
      results([{ format: 1, kind: "daily-backfill", trip: 50, emojiLine: "✅✅✅✅", hints: 0 }]),
      results([{ format: 1, kind: "daily", trip: 56, guesses: PERFECT, hints: 0 }]),
      read("/api/daily/56"),
      ...[55, 54, 53, 52, 51].map((trip) => read(`/api/daily/${trip}`, {})),
      read("/api/boards/daily/56"),
    ]);
    expect(stored()).toEqual({
      "akle:player": PLAYER_ID,
      "akle:history": {
        50: { ...earlier, sent: { answer: "accepted" } },
        56: { ...earlier, sent: { answer: "accepted" } },
      },
      "akle:game": { tripNumber: 56, guesses: PERFECT },
    });
  });

  test("sees no word of being signed out", async () => {
    const storage = memoryStorage();
    storage.setItem("akle:player", JSON.stringify(PLAYER_ID));

    const tab = await openTab(storage, recordingFetch(api()).fetch);
    await play(tab, PERFECT);
    await click(buttonNamed(tab, "Global statistik"));

    expect(tab.textContent).not.toContain("utloggad");
  });
});
