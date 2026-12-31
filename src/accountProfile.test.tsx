import { describe, expect, test } from "bun:test";
import { memoryStorage } from "./progress/storage";
import { api } from "./server/testApi";
import { buttonNamed, recordingFetch, setUpAppPage } from "./testSupport/appPage";

const { openTab, click, settle } = await setUpAppPage();

type Server = ReturnType<typeof api>;

const question = (tab: HTMLElement) => tab.querySelector<HTMLElement>(".account-invite");
const notice = (tab: HTMLElement) => tab.querySelector(".account-notice")?.textContent;
const alert = (within: HTMLElement) => within.querySelector('[role="alert"]')?.textContent;
const group = (tab: HTMLElement, label: string) =>
  tab.querySelector<HTMLElement>(`[role="group"][aria-label="${label}"]`);

const STREAK = "Vem ser din svit?";
const STATISTICS = "Vem ser din statistik?";
const RECENT_TRIPS = "Vem ser dina senaste dagliga resor?";
const FAILED = "Det gick inte att spara just nu. Försök igen.";

/** What each item is set to, as the pressed buttons say. */
const chosen = (tab: HTMLElement) =>
  [STREAK, STATISTICS, RECENT_TRIPS].map((label) =>
    [...(group(tab, label)?.querySelectorAll('[aria-pressed="true"]') ?? [])]
      .map((button) => button.textContent)
      .join(),
  );
/** The box an item is set in, with its note and any error. */
const setting = (tab: HTMLElement, label: string) =>
  group(tab, label)!.closest<HTMLElement>(".account-setting")!;

const stored = (server: Server) =>
  server.sqlite
    .query<Record<string, string>, []>(
      "SELECT streak, statistics, recent_trips FROM profile_visibility",
    )
    .all()
    .map((row) => Object.values(row));

/** Presses a button that has the focus, as a player does. */
async function press(button: HTMLElement) {
  button.focus();
  await click(button);
  await settle();
}

/** Ada's account page; unasked, as an account from before profiles. */
async function openAsAda({ asked = true, path = "/konto" } = {}) {
  const server = api();
  const ada = await server.signIn("Ada");
  if (!asked) server.sqlite.run("DELETE FROM profile_visibility");
  const storage = memoryStorage();
  storage.setItem(
    "akle:account",
    JSON.stringify({ id: ada.id, username: "Ada", historyRevision: null }),
  );
  const recorder = recordingFetch(server, { cookie: ada.cookie });
  const tab = await openTab(storage, recorder.fetch, { path, accountsOpen: true });
  return { server, ada, recorder, tab };
}

/** Changes the account as the server sends it. */
function sendAccountWith(
  { recorder, server }: Pick<Awaited<ReturnType<typeof openAsAda>>, "recorder" | "server">,
  change: (account: Record<string, unknown>) => void,
) {
  const { fetch } = recordingFetch(server, { cookie: recorder.cookie });
  recorder.intercept = async ({ method, path, headers }) => {
    if (method !== "GET" || path !== "/api/account") return undefined;
    const account = await (await fetch(path, { headers })).json();
    change(account);
    return Response.json(account);
  };
}

describe("the question about a profile", () => {
  test.each(["/konto", "/konto/installningar"])(
    "is asked above the tabs at %s, and nothing can be set before",
    async (path) => {
      const { tab, server } = await openAsAda({ asked: false, path });

      expect(question(tab)?.textContent).toContain("Vill du visa en profil för dina vänner?");
      expect(question(tab)?.querySelector('a[href="/integritet"]')).not.toBeNull();
      const tabs = tab.querySelector(".account-tabs")!;
      expect(question(tab)!.compareDocumentPosition(tabs) & 4).toBe(4);
      expect(group(tab, STREAK)).toBeNull();
      expect(stored(server)).toEqual([]);
    },
  );

  test("says who sees what the profile shows, and that the username shows before an answer", async () => {
    const { tab } = await openAsAda({ asked: false });

    expect(question(tab)?.textContent).toContain(
      "Bara dina vänner ser det, om du inte väljer något annat.",
    );
    expect(question(tab)?.textContent).toContain(
      "Tills du har svarat visas bara ditt användarnamn, och du kan ändra dig när du vill under Inställningar.",
    );
  });

  test.each([
    ["Visa för mina vänner", "friends", "Vänner", "Dina vänner kan nu se din profil."],
    [
      "Visa inget",
      "nobody",
      "Ingen",
      "Bara ditt användarnamn visas på din profil. Du kan ändra dig under Inställningar.",
    ],
  ])("%p is saved, said and not asked again", async (button, level, name, news) => {
    const { tab, server, recorder } = await openAsAda({ asked: false });
    const syncs = () => recorder.calls().filter((call) => call === "POST /api/account/sync").length;
    const before = syncs();

    await press(buttonNamed(tab, button));

    expect(stored(server)).toEqual([[level, level, level]]);
    expect(question(tab)).toBeNull();
    expect(notice(tab)).toBe(news);
    expect(document.activeElement?.textContent).toBe("Konto");
    expect(chosen(tab)).toEqual([name, name, name]);
    // For the dot on the header's icon.
    expect(syncs()).toBe(before + 1);
  });

  test("answered on another device meanwhile, that answer stays and is what shows", async () => {
    const { tab, server, ada } = await openAsAda({ asked: false });
    server.sqlite.run(
      "INSERT INTO profile_visibility VALUES (?, 'nobody', 'friends', 'nobody', 0)",
      [ada.id],
    );

    await press(buttonNamed(tab, "Visa för mina vänner"));

    expect(notice(tab)).toBe(
      "Du har redan svarat på en annan enhet. Under Inställningar ser du vem som ser vad.",
    );
    expect(chosen(tab)).toEqual(["Ingen", "Vänner", "Ingen"]);
  });

  test("an answer that wasn't saved can be given again", async () => {
    const { tab, server, recorder } = await openAsAda({ asked: false });
    recorder.intercept = ({ path }) =>
      path === "/api/account/profile" ? new Response(null, { status: 500 }) : undefined;

    await press(buttonNamed(tab, "Visa inget"));
    expect(alert(question(tab)!)).toBe(FAILED);
    expect(document.activeElement?.textContent).toBe("Visa inget");
    expect(stored(server)).toEqual([]);

    recorder.intercept = undefined;
    await press(buttonNamed(tab, "Visa inget"));
    expect(question(tab)).toBeNull();
  });

  test("only the first of two quick presses counts", async () => {
    const { tab, recorder } = await openAsAda({ asked: false });
    let answer = () => {};
    recorder.intercept = async ({ path }) => {
      if (path === "/api/account/profile") await new Promise<void>((go) => (answer = go));
      return undefined;
    };

    await press(buttonNamed(tab, "Visa inget"));
    expect(buttonNamed(tab, "Visa för mina vänner").getAttribute("aria-disabled")).toBe("true");
    await press(buttonNamed(tab, "Visa för mina vänner"));
    answer();
    await settle();

    expect(recorder.calls().filter((call) => call === "POST /api/account/profile")).toHaveLength(1);
    expect(chosen(tab)).toEqual(["Ingen", "Ingen", "Ingen"]);
  });

  test("with the session over, the page asks for a login", async () => {
    const { tab, server } = await openAsAda({ asked: false });
    server.sqlite.run("DELETE FROM sessions");

    await press(buttonNamed(tab, "Visa inget"));

    expect(question(tab)).toBeNull();
    expect(tab.querySelector('.account-page input[type="email"]')).not.toBeNull();
  });
});

describe("who sees what", () => {
  const openSettings = () => openAsAda({ path: "/konto/installningar" });

  test("starts at friends for a new account, which isn't asked", async () => {
    const { tab } = await openSettings();

    expect(question(tab)).toBeNull();
    expect(chosen(tab)).toEqual(["Vänner", "Vänner", "Vänner"]);
    expect(setting(tab, STREAK).textContent).toContain("Syns för dina vänner");
    const link = [...tab.querySelectorAll("a")].find(
      ({ textContent }) => textContent === "Visa din profil",
    );
    expect(link?.getAttribute("href")).toBe("/profil?namn=Ada");
  });

  test("says that recent trips can give away a hidden streak", async () => {
    const { tab } = await openSettings();

    expect(tab.textContent).toContain(
      "Den som ser dina senaste dagliga resor kan ofta räkna ut din svit, även om du döljer den.",
    );
  });

  test("a press changes one item at once, and leaves what another device set", async () => {
    const { tab, server } = await openSettings();
    server.sqlite.run("UPDATE profile_visibility SET recent_trips = 'nobody'");

    const all = buttonNamed(group(tab, STREAK)!, "Alla");
    await press(all);

    expect(stored(server)).toEqual([["anyone", "friends", "nobody"]]);
    expect(chosen(tab)).toEqual(["Alla", "Vänner", "Ingen"]);
    expect(setting(tab, STREAK).textContent).toContain("Syns för alla, även utan konto");
    expect(setting(tab, RECENT_TRIPS).textContent).toContain("Syns bara för dig");
    expect(document.activeElement).toBe(all);
  });

  test("the level moves only once it is saved, and other presses wait for that", async () => {
    const { tab, recorder } = await openSettings();
    let answer = () => {};
    recorder.intercept = async ({ method }) => {
      if (method === "PUT") await new Promise<void>((go) => (answer = go));
      return undefined;
    };

    await press(buttonNamed(group(tab, STREAK)!, "Ingen"));
    expect(chosen(tab)).toEqual(["Vänner", "Vänner", "Vänner"]);
    await press(buttonNamed(group(tab, STATISTICS)!, "Alla"));
    answer();
    await settle();

    expect(chosen(tab)).toEqual(["Ingen", "Vänner", "Vänner"]);
    expect(recorder.calls().filter((call) => call.startsWith("PUT"))).toHaveLength(1);
  });

  test("the level shown as chosen is sent too, as another device may have changed it", async () => {
    const { tab, server } = await openSettings();
    server.sqlite.run("UPDATE profile_visibility SET streak = 'anyone', statistics = 'nobody'");

    await press(buttonNamed(group(tab, STREAK)!, "Vänner"));

    expect(stored(server)).toEqual([["friends", "nobody", "friends"]]);
    expect(chosen(tab)).toEqual(["Vänner", "Ingen", "Vänner"]);
  });

  describe("a save whose reply is lost", () => {
    /** The server gets the save, but the page never hears back; nor of the account, if `offline`. */
    async function loseReply({ offline = false } = {}) {
      const opened = await openSettings();
      const { fetch } = recordingFetch(opened.server, { cookie: opened.ada.cookie });
      opened.recorder.intercept = async ({ method, path, headers, body }) => {
        if (method === "PUT") {
          await fetch(path, { method, headers, body: JSON.stringify(body) });
          throw new TypeError("Failed to fetch");
        }
        if (offline) throw new TypeError("Failed to fetch");
        return undefined;
      };
      await press(buttonNamed(group(opened.tab, STREAK)!, "Alla"));
      expect(stored(opened.server)).toEqual([["anyone", "friends", "friends"]]);
      return opened;
    }

    test("shows as saved once the account says so", async () => {
      const { tab } = await loseReply();

      expect(chosen(tab)).toEqual(["Alla", "Vänner", "Vänner"]);
      expect(alert(setting(tab, STREAK))).toBeUndefined();
    });

    test("can be taken back even while the page can't tell that it was saved", async () => {
      const { tab, server, recorder } = await loseReply({ offline: true });
      expect(chosen(tab)).toEqual(["Vänner", "Vänner", "Vänner"]);
      expect(alert(setting(tab, STREAK))).toBe(FAILED);

      recorder.intercept = undefined;
      await press(buttonNamed(group(tab, STREAK)!, "Vänner"));

      expect(stored(server)).toEqual([["friends", "friends", "friends"]]);
      expect(alert(setting(tab, STREAK))).toBeUndefined();
    });
  });

  test("after a failed save the levels are those the server has", async () => {
    const { tab, server, recorder } = await openSettings();
    server.sqlite.run("UPDATE profile_visibility SET streak = 'anyone'");
    recorder.intercept = ({ method }) =>
      method === "PUT" ? new Response(null, { status: 500 }) : undefined;

    await press(buttonNamed(group(tab, STREAK)!, "Ingen"));

    expect(chosen(tab)).toEqual(["Alla", "Vänner", "Vänner"]);
    expect(alert(setting(tab, STREAK))).toBe(FAILED);
  });

  test("one that couldn't be saved stays as it was, and says so by the item", async () => {
    const { tab, recorder } = await openSettings();
    recorder.intercept = ({ method }) =>
      method === "PUT" ? new Response(null, { status: 500 }) : undefined;

    await press(buttonNamed(group(tab, STATISTICS)!, "Ingen"));

    expect(chosen(tab)).toEqual(["Vänner", "Vänner", "Vänner"]);
    expect(alert(setting(tab, STATISTICS))).toBe(FAILED);
    expect(alert(setting(tab, STREAK))).toBeUndefined();

    recorder.intercept = undefined;
    await press(buttonNamed(group(tab, STATISTICS)!, "Ingen"));
    expect(alert(setting(tab, STATISTICS))).toBeUndefined();
    expect(chosen(tab)).toEqual(["Vänner", "Ingen", "Vänner"]);
  });

  test("an account that turns out not to have been asked is asked", async () => {
    const { tab, server } = await openSettings();
    server.sqlite.run("DELETE FROM profile_visibility");

    await press(buttonNamed(group(tab, STREAK)!, "Alla"));

    expect(question(tab)).not.toBeNull();
    expect(group(tab, STREAK)).toBeNull();
    expect(document.activeElement?.textContent).toBe("Konto");
    expect(stored(server)).toEqual([]);
  });

  test("a Worker from before profiles gets neither the question nor the settings", async () => {
    const opened = await openSettings();
    sendAccountWith(opened, (account) => delete account.profile);
    const storage = memoryStorage();
    storage.setItem(
      "akle:account",
      JSON.stringify({ id: opened.ada.id, username: "Ada", historyRevision: null }),
    );

    const tab = await openTab(storage, opened.recorder.fetch, {
      path: "/konto/installningar",
      accountsOpen: true,
    });

    expect(tab.textContent).toContain("Ändra");
    expect(question(tab)).toBeNull();
    expect(group(tab, STREAK)).toBeNull();
  });
});
