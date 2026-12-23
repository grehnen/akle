import { describe, expect, test } from "bun:test";
import { memoryStorage } from "./progress/storage";
import { api, PLAYER_ID, type SignedInDevice } from "./server/testApi";
import { buttonNamed, recordingFetch, setUpAppPage } from "./testSupport/appPage";

const { openTab, click, play } = await setUpAppPage();

const PERFECT = ["B", "C", "D", "E"];
const PERFEKT = { won: true, extra: 0, perfect: true, hintsUsed: 0, emojiLine: "✅✅✅✅" };

/** A browser's storage signed in to the account, its history not yet fetched. */
function signedInTo({ id, username }: Pick<SignedInDevice, "id" | "username">) {
  const storage = memoryStorage();
  storage.setItem("akle:account", JSON.stringify({ id, username, historyRevision: null }));
  return storage;
}

const read = (storage: ReturnType<typeof memoryStorage>, key: string) =>
  JSON.parse(storage.getItem(key) ?? "null");

describe("playing on a signed-in device", () => {
  test("a finish counts for the account, whose pool marks it", async () => {
    const server = api();
    const ada = await server.signIn();
    const recorder = recordingFetch(server, { cookie: ada.cookie });
    const storage = signedInTo(ada);

    const tab = await openTab(storage, recorder.fetch);
    await play(tab, PERFECT);
    await click(buttonNamed(tab, "Global statistik"));

    expect(read(storage, "akle:history")[56].sent).toEqual({ answer: "accepted" });
    expect(tab.querySelector("#result-panel-global li[aria-current]")?.textContent).toContain("Du");
    expect(storage.getItem("akle:player")).toBeNull();
  });
});

describe("today's trip, already finished on another device", () => {
  const PLUS_TWO = {
    won: true,
    extra: 2,
    perfect: false,
    hintsUsed: 0,
    emojiLine: "🟥🟥✅✅✅✅",
    sent: { answer: "duplicate" },
    synced: true,
  };
  /** The result as shared, after its heading. */
  async function shared(tab: HTMLElement) {
    let copied = "";
    Object.assign(globalThis.navigator, {
      clipboard: { writeText: async (text: string) => void (copied = text) },
    });
    await click(buttonNamed(tab, "Dela resultat"));
    Reflect.deleteProperty(globalThis.navigator, "clipboard");
    return copied;
  }

  test("stays playable here, and what's shared is the game on screen", async () => {
    const server = api();
    const ada = await server.signIn();
    const storage = signedInTo(ada);
    storage.setItem("akle:history", JSON.stringify({ 56: PLUS_TWO }));

    const tab = await openTab(storage, recordingFetch(server, { cookie: ada.cookie }).fetch);
    await play(tab, ["X1", "X2", "X3", ...PERFECT]);

    expect(await shared(tab)).toContain("🟧🟧🟧✅✅✅✅");
    expect(read(storage, "akle:history")[56].emojiLine).toBe("🟥🟥✅✅✅✅");
  });

  test("a better finish here is the one that counts", async () => {
    const server = api();
    const ada = await server.signIn();
    const storage = signedInTo(ada);
    storage.setItem("akle:history", JSON.stringify({ 56: PLUS_TWO }));

    const tab = await openTab(storage, recordingFetch(server, { cookie: ada.cookie }).fetch);
    await play(tab, PERFECT);

    expect(read(storage, "akle:history")[56]).toMatchObject({
      ...PERFEKT,
      sent: { answer: "accepted" },
    });
  });
});

describe("a session that has ended", () => {
  test.each(["Fördelning", "Topplista"])("%s says so instead of loading", async (view) => {
    const storage = signedInTo({ id: "acc-1", username: "Ada" });
    const tab = await openTab(storage, recordingFetch(api()).fetch);
    await play(tab, PERFECT);

    await click(buttonNamed(tab, "Global statistik"));
    await click(buttonNamed(tab, view));

    const alert = tab.querySelector('#result-panel-global [role="alert"]');
    expect(alert?.textContent).toBe("Du är utloggad. Logga in igen.");
    expect(alert?.querySelector("a")?.getAttribute("href")).toBe("/konto");
    expect(read(storage, "akle:history")).toEqual({ 56: PERFEKT });
  });

  test("a player merged into an account elsewhere loses no result either", async () => {
    const server = api();
    const ada = await server.signIn();
    server.sqlite.run("INSERT INTO claimed_players VALUES (?, ?)", [
      "9ef0d8ece16599940c60087dc8443fcfb973a5be652e2d680eef7c77cb7b59cb",
      ada.id,
    ]);
    const storage = memoryStorage();
    storage.setItem("akle:player", JSON.stringify(PLAYER_ID));

    const tab = await openTab(storage, recordingFetch(server).fetch);
    await play(tab, PERFECT);

    expect(read(storage, "akle:history")).toEqual({ 56: PERFEKT });
    expect(storage.getItem("akle:send-wait")).toBeNull();
  });
});
