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

const STATISTICS = "Vem ser din statistik?";
const RECENT_TRIPS = "Vem ser dina senaste dagliga resor?";
const FAILED = "Det gick inte att spara just nu. Försök igen.";

/** What each item is set to, as the pressed buttons say. */
const chosen = (tab: HTMLElement) =>
  [STATISTICS, RECENT_TRIPS].map((label) =>
    [...(group(tab, label)?.querySelectorAll('[aria-pressed="true"]') ?? [])]
      .map((button) => button.textContent)
      .join(),
  );
/** The box an item is set in, with its note and any error. */
const setting = (tab: HTMLElement, label: string) =>
  group(tab, label)!.closest<HTMLElement>(".account-setting")!;

const stored = (server: Server) =>
  server.sqlite
    .query<Record<string, string>, []>("SELECT statistics, recent_trips FROM profile_visibility")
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
      expect(group(tab, STATISTICS)).toBeNull();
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

    expect(stored(server)).toEqual([[level, level]]);
    expect(question(tab)).toBeNull();
    expect(notice(tab)).toBe(news);
    expect(document.activeElement?.textContent).toBe("Konto");
    expect(chosen(tab)).toEqual([name, name]);
    // For the dot on the header's icon.
    expect(syncs()).toBe(before + 1);
  });

  test("answered on another device meanwhile, that answer stays and is what shows", async () => {
    const { tab, server, ada } = await openAsAda({ asked: false });
    server.sqlite.run("INSERT INTO profile_visibility VALUES (?, 'nobody', 'friends', 0)", [
      ada.id,
    ]);

    await press(buttonNamed(tab, "Visa för mina vänner"));

    expect(notice(tab)).toBe(
      "Du har redan svarat på en annan enhet. Under Inställningar ser du vem som ser vad.",
    );
    expect(chosen(tab)).toEqual(["Ingen", "Vänner"]);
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
    expect(chosen(tab)).toEqual(["Ingen", "Ingen"]);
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
    expect(chosen(tab)).toEqual(["Vänner", "Vänner"]);
    expect(setting(tab, STATISTICS).textContent).toContain("Syns för dina vänner");
    const link = [...tab.querySelectorAll("a")].find(
      ({ textContent }) => textContent === "Visa din profil",
    );
    expect(link?.getAttribute("href")).toBe("/profil?namn=Ada");
  });

  test("says that recent trips can give away the streak even with the statistics hidden", async () => {
    const { tab } = await openSettings();

    expect(tab.textContent).toContain(
      "Den som ser dina senaste dagliga resor kan ofta räkna ut din svit, även om du döljer din statistik.",
    );
  });

  test("a press changes one item at once, and leaves what another device set", async () => {
    const { tab, server } = await openSettings();
    server.sqlite.run("UPDATE profile_visibility SET recent_trips = 'nobody'");

    const all = buttonNamed(group(tab, STATISTICS)!, "Alla");
    await press(all);

    expect(stored(server)).toEqual([["anyone", "nobody"]]);
    expect(chosen(tab)).toEqual(["Alla", "Ingen"]);
    expect(setting(tab, STATISTICS).textContent).toContain("Syns för alla, även utan konto");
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

    await press(buttonNamed(group(tab, STATISTICS)!, "Ingen"));
    expect(chosen(tab)).toEqual(["Vänner", "Vänner"]);
    await press(buttonNamed(group(tab, RECENT_TRIPS)!, "Alla"));
    answer();
    await settle();

    expect(chosen(tab)).toEqual(["Ingen", "Vänner"]);
    expect(recorder.calls().filter((call) => call.startsWith("PUT"))).toHaveLength(1);
  });

  test("the level shown as chosen is sent too, as another device may have changed it", async () => {
    const { tab, server } = await openSettings();
    server.sqlite.run(
      "UPDATE profile_visibility SET statistics = 'anyone', recent_trips = 'nobody'",
    );

    await press(buttonNamed(group(tab, STATISTICS)!, "Vänner"));

    expect(stored(server)).toEqual([["friends", "nobody"]]);
    expect(chosen(tab)).toEqual(["Vänner", "Ingen"]);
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
      await press(buttonNamed(group(opened.tab, STATISTICS)!, "Alla"));
      expect(stored(opened.server)).toEqual([["anyone", "friends"]]);
      return opened;
    }

    test("shows as saved once the account says so", async () => {
      const { tab } = await loseReply();

      expect(chosen(tab)).toEqual(["Alla", "Vänner"]);
      expect(alert(setting(tab, STATISTICS))).toBeUndefined();
    });

    test("can be taken back even while the page can't tell that it was saved", async () => {
      const { tab, server, recorder } = await loseReply({ offline: true });
      expect(chosen(tab)).toEqual(["Vänner", "Vänner"]);
      expect(alert(setting(tab, STATISTICS))).toBe(FAILED);

      recorder.intercept = undefined;
      await press(buttonNamed(group(tab, STATISTICS)!, "Vänner"));

      expect(stored(server)).toEqual([["friends", "friends"]]);
      expect(alert(setting(tab, STATISTICS))).toBeUndefined();
    });
  });

  test("after a failed save the levels are those the server has", async () => {
    const { tab, server, recorder } = await openSettings();
    server.sqlite.run("UPDATE profile_visibility SET statistics = 'anyone'");
    recorder.intercept = ({ method }) =>
      method === "PUT" ? new Response(null, { status: 500 }) : undefined;

    await press(buttonNamed(group(tab, STATISTICS)!, "Ingen"));

    expect(chosen(tab)).toEqual(["Alla", "Vänner"]);
    expect(alert(setting(tab, STATISTICS))).toBe(FAILED);
  });

  test("one that couldn't be saved stays as it was, and says so by the item", async () => {
    const { tab, recorder } = await openSettings();
    recorder.intercept = ({ method }) =>
      method === "PUT" ? new Response(null, { status: 500 }) : undefined;

    await press(buttonNamed(group(tab, RECENT_TRIPS)!, "Ingen"));

    expect(chosen(tab)).toEqual(["Vänner", "Vänner"]);
    expect(alert(setting(tab, RECENT_TRIPS))).toBe(FAILED);
    expect(alert(setting(tab, STATISTICS))).toBeUndefined();

    recorder.intercept = undefined;
    await press(buttonNamed(group(tab, RECENT_TRIPS)!, "Ingen"));
    expect(alert(setting(tab, RECENT_TRIPS))).toBeUndefined();
    expect(chosen(tab)).toEqual(["Vänner", "Ingen"]);
  });

  test("an account that turns out not to have been asked is asked", async () => {
    const { tab, server } = await openSettings();
    server.sqlite.run("DELETE FROM profile_visibility");

    await press(buttonNamed(group(tab, STATISTICS)!, "Alla"));

    expect(question(tab)).not.toBeNull();
    expect(group(tab, STATISTICS)).toBeNull();
    expect(document.activeElement?.textContent).toBe("Konto");
    expect(stored(server)).toEqual([]);
  });

  test("a Worker from before profiles gets neither the question nor the settings", async () => {
    const opened = await openSettings();
    sendAccountWith(opened, (account) => {
      delete account.profile;
      delete account.acceptsFriendRequests;
    });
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
    expect(group(tab, STATISTICS)).toBeNull();
    expect(group(tab, "Ta emot vänförfrågningar")).toBeNull();
  });
});

describe("taking friend requests", () => {
  const openSettings = () => openAsAda({ path: "/konto/installningar" });
  const REQUESTS = "Ta emot vänförfrågningar";
  const isOn = (tab: HTMLElement) =>
    group(tab, REQUESTS)?.querySelector('[aria-pressed="true"]')?.textContent;
  const storedOn = ({ sqlite }: Server) =>
    sqlite
      .query<{ accepts: number }, []>("SELECT accepts_friend_requests AS accepts FROM accounts")
      .all()
      .map(({ accepts }) => accepts === 1);
  const turn = (tab: HTMLElement, name: "Av" | "På") =>
    press(buttonNamed(group(tab, REQUESTS)!, name));

  test("is on from the start, and says what turning it off means", async () => {
    const { tab } = await openSettings();

    expect(isOn(tab)).toBe("På");
    expect(setting(tab, REQUESTS).textContent).toContain("Andra kan skicka till dig");
    expect(setting(tab, REQUESTS).textContent).toContain(
      "När de är av kan bara den som har din vänlänk bli din vän. En vänlänk gäller i 7 dagar.",
    );
  });

  test("can be set before the question about the profile is answered", async () => {
    const { tab, server } = await openAsAda({ asked: false, path: "/konto/installningar" });

    await turn(tab, "Av");

    expect(storedOn(server)).toEqual([false]);
    expect(question(tab)).not.toBeNull();
  });

  test("is turned off and on again", async () => {
    const { tab, server } = await openSettings();

    await turn(tab, "Av");
    expect(storedOn(server)).toEqual([false]);
    expect(isOn(tab)).toBe("Av");
    expect(setting(tab, REQUESTS).textContent).toContain("Andra kan inte skicka till dig");
    expect(document.activeElement?.textContent).toBe("Av");

    await turn(tab, "På");
    expect(storedOn(server)).toEqual([true]);
    expect(isOn(tab)).toBe("På");
  });

  test("moves only once it is saved, and takes one press at a time", async () => {
    const { tab, recorder } = await openSettings();
    const held = Promise.withResolvers<undefined>();
    recorder.intercept = ({ method }) => (method === "PUT" ? held.promise : undefined);

    await turn(tab, "Av");
    expect(isOn(tab)).toBe("På");
    await turn(tab, "På");
    held.resolve(undefined);
    await settle();

    expect(isOn(tab)).toBe("Av");
    expect(recorder.calls().filter((call) => call.startsWith("PUT"))).toHaveLength(1);
  });

  test.each(["the profile's first", "the requests' first"])(
    "saved together with who sees the profile, both stay, %s",
    async (order) => {
      const { tab, recorder, server } = await openSettings();
      const held = {
        "/api/account/profile/statistics": Promise.withResolvers<undefined>(),
        "/api/account/friend-requests": Promise.withResolvers<undefined>(),
      };
      recorder.intercept = ({ path }) => held[path as keyof typeof held]?.promise;

      await press(buttonNamed(group(tab, STATISTICS)!, "Alla"));
      await turn(tab, "Av");
      const answers = Object.values(held);
      if (order === "the requests' first") answers.reverse();
      for (const answer of answers) {
        answer.resolve(undefined);
        await settle();
      }

      expect([chosen(tab)[0], isOn(tab)]).toEqual(["Alla", "Av"]);
      expect([stored(server)[0]![0], storedOn(server)]).toEqual(["anyone", [false]]);
    },
  );

  test("after a failed save it is what the server has, and says that it wasn't saved", async () => {
    const { tab, server, recorder } = await openSettings();
    server.sqlite.run("UPDATE accounts SET accepts_friend_requests = 0");
    recorder.intercept = ({ method }) =>
      method === "PUT" ? new Response(null, { status: 500 }) : undefined;

    await turn(tab, "På");

    expect(isOn(tab)).toBe("Av");
    expect(alert(setting(tab, REQUESTS))).toBe(FAILED);
    expect(alert(setting(tab, STATISTICS))).toBeUndefined();

    recorder.intercept = undefined;
    await turn(tab, "På");
    expect(isOn(tab)).toBe("På");
    expect(alert(setting(tab, REQUESTS))).toBeUndefined();
  });

  test.each([false, true])(
    "a save whose reply is lost shows as saved once that is known; offline: %p",
    async (offline) => {
      const { tab, server, ada, recorder } = await openSettings();
      const { fetch } = recordingFetch(server, { cookie: ada.cookie });
      recorder.intercept = async ({ method, path, headers, body }) => {
        if (method === "PUT") {
          await fetch(path, { method, headers, body: JSON.stringify(body) });
          throw new TypeError("Failed to fetch");
        }
        if (offline) throw new TypeError("Failed to fetch");
        return undefined;
      };

      await turn(tab, "Av");

      expect(storedOn(server)).toEqual([false]);
      expect(isOn(tab)).toBe(offline ? "På" : "Av");
      expect(alert(setting(tab, REQUESTS))).toBe(offline ? FAILED : undefined);
    },
  );

  test("with the session over, the page asks for a login", async () => {
    const { tab, server } = await openSettings();
    server.sqlite.run("DELETE FROM sessions");

    await turn(tab, "Av");

    expect(tab.querySelector('.account-page input[type="email"]')).not.toBeNull();
  });
});
