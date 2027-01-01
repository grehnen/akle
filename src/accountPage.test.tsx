import { describe, expect, test } from "bun:test";
import { act } from "react";
import { accountsShown } from "./accounts/accountsShown";
import { cancelSignIn, completeSignIn, mergeQuestion } from "./accounts/signIn";
import { globalStatsOver } from "./globalStats/globalStats";
import { type KeyValueStorage, memoryStorage } from "./progress/storage";
import { api, DEC_20, PLAYER_ID, type SignedInDevice } from "./server/testApi";
import { buttonNamed, recordingFetch, setUpAppPage } from "./testSupport/appPage";
import { LAST_CHANGED } from "./ui/privacyNoticeDate";

const { dom, openTab, closeTabs, click, settle, tellOtherTabs } = await setUpAppPage();

type Server = ReturnType<typeof api>;
type Recorder = ReturnType<typeof recordingFetch>;

const MINUTE = 60_000;
const PERFEKT = { won: true, extra: 0, perfect: true, hintsUsed: 0, emojiLine: "✅✅✅✅" };
const PLUS_ONE = { won: true, extra: 1, perfect: false, hintsUsed: 0, emojiLine: "🟥✅✅✅✅" };

const keep = (storage: KeyValueStorage, key: string, value: unknown) =>
  storage.setItem(key, JSON.stringify(value));
const read = (storage: KeyValueStorage, key: string) => JSON.parse(storage.getItem(key) ?? "null");

const header = (tab: HTMLElement) => tab.querySelector<HTMLElement>(".site-header")!;
const heading = (tab: HTMLElement) => tab.querySelector(".account-page h2")?.textContent;
const signedInName = (tab: HTMLElement) =>
  tab.querySelector(".account-identity strong")?.textContent;
const alert = (tab: HTMLElement) => tab.querySelector('.account-page [role="alert"]')?.textContent;
const notice = (tab: HTMLElement) => tab.querySelector(".account-notice")?.textContent;
const field = (tab: HTMLElement) => tab.querySelector<HTMLInputElement>(".account-field input")!;
const hasButton = (tab: HTMLElement, name: string) =>
  [...tab.querySelectorAll("button")].some((button) => button.textContent === name);

/** Opens /konto, with a clock of its own that the test can move. */
async function openAccountPage(
  recorder: Recorder,
  storage = memoryStorage(),
  props: Parameters<typeof openTab>[2] = {},
) {
  return openTab(storage, recorder.fetch, { path: "/konto", accountsOpen: true, ...props });
}

/** Opens the tab with everything on the account but its friends, and gives its panel. */
async function openSettings(tab: HTMLElement) {
  await click(tab.querySelector<HTMLElement>('.account-tabs a[href="/konto/installningar"]')!);
  return tab.querySelector<HTMLElement>(".account-panel:not([hidden])")!;
}

/** Fills in the form's one field, and submits it. */
async function submit(tab: HTMLElement, value: string) {
  const setValue = Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, "value");
  const input = field(tab);
  await act(async () => {
    setValue?.set?.call(input, value);
    input.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
  });
  await click(input.form!.querySelector<HTMLElement>('button[type="submit"]')!);
}

const lastCode = (server: Server) => server.mailbox.sent.at(-1)!.code;

/** Logs in on the open page as far as an emailed code goes. */
async function logIn(tab: HTMLElement, server: Server, email: string) {
  await submit(tab, email);
  await submit(tab, lastCode(server));
}

/** An account whose address is `<name>@example.com`, as `server.signIn` makes them. */
const accountOf = (server: Server, username: string) => server.signIn(username);

/** A device already signed in to the account, as the game leaves it. */
function signedInTo({ id, username }: Pick<SignedInDevice, "id" | "username">) {
  const storage = memoryStorage();
  keep(storage, "akle:account", { id, username, historyRevision: null });
  return storage;
}

describe("while accounts are closed", () => {
  test("the header has its four buttons, and /konto says so without asking the server", async () => {
    const recorder = recordingFetch(api());

    const storage = memoryStorage();
    const accountsOpen = accountsShown(storage, null);

    const tab = await openTab(storage, recorder.fetch, { path: "/konto", accountsOpen });

    expect(header(tab).className).toBe("site-header");
    expect(header(tab).querySelectorAll(".header-button")).toHaveLength(4);
    expect(tab.textContent).toContain(
      "Konton är inte öppna än. Spelet fungerar precis som vanligt utan.",
    );
    expect(tab.querySelector("form")).toBeNull();
    expect(recorder.calls()).toEqual([]);
  });

  test("a device already signed in keeps its icon and its page", async () => {
    const server = api();
    const ada = await accountOf(server, "Ada");
    const recorder = recordingFetch(server, { cookie: ada.cookie });

    const storage = signedInTo(ada);
    const accountsOpen = accountsShown(storage, null);

    const tab = await openAccountPage(recorder, storage, { accountsOpen });

    expect(header(tab).querySelector('a[aria-label="Konto"]')).not.toBeNull();
    expect(signedInName(tab)).toBe("Ada");
  });
});

describe("the page", () => {
  test.each(["/konto", "/konto/", "/konto.html"])("%s opens it, named in the tab", async (path) => {
    const tab = await openAccountPage(recordingFetch(api()), memoryStorage(), { path });

    expect(heading(tab)).toBe("Logga in eller skapa konto");
    expect(document.title).toBe("Åkle – Konto");
    const icon = header(tab).querySelector('a[aria-label="Konto"]');
    expect(icon?.getAttribute("href")).toBe("/konto");
    expect(icon?.getAttribute("aria-current")).toBe("page");
  });

  test("the icon comes last in the header, and only there once accounts are open", async () => {
    const tab = await openTab(memoryStorage(), recordingFetch(api()).fetch, { accountsOpen: true });

    const labels = [...header(tab).querySelectorAll(".header-button")].map((button) =>
      button.getAttribute("aria-label"),
    );
    expect(labels).toEqual(["Så spelar du", "Visa statistik", "Resplan", "Fri resa", "Konto"]);
  });

  test("an unreachable server can be tried again", async () => {
    const recorder = recordingFetch(api());
    recorder.intercept = () => new Response(null, { status: 500 });
    const tab = await openAccountPage(recorder);
    expect(tab.textContent).toContain("Kontot kan inte visas just nu.");

    recorder.intercept = undefined;
    await click(buttonNamed(tab, "Försök igen"));

    expect(heading(tab)).toBe("Logga in eller skapa konto");
  });
});

describe("signing up", () => {
  test("says what an account means before there is one, then signs the device in", async () => {
    const server = api();
    const recorder = recordingFetch(server);
    const storage = memoryStorage();
    keep(storage, "akle:history", { 55: PERFEKT });
    const tab = await openAccountPage(recorder, storage);

    await submit(tab, " ada@example.com ");
    expect(server.mailbox.sent.map(({ to }) => to)).toEqual(["ada@example.com"]);
    expect(heading(tab)).toBe("Skriv in koden");
    const code = lastCode(server);
    await submit(tab, `${code.slice(0, 4)} ${code.slice(4)}`);

    expect(heading(tab)).toBe("Skapa konto");
    expect(tab.textContent).toContain(
      "Du går med i global statistik och topplistor, där alla ser ditt användarnamn. Dina resultat skickas till Åkles server, även de som redan finns på enheten.",
    );
    expect(tab.textContent).toContain(
      "På din profil ser dina vänner din statistik och hur det gick på dina senaste dagliga resor. Du kan ändra det under Inställningar, och radera kontot när du vill. Du behöver vara minst 13 år.",
    );
    expect(tab.textContent).toContain("Kan ändras senare");
    expect(tab.querySelector('.account-page a[href="/integritet"]')).not.toBeNull();
    expect(recorder.calls()).not.toContain("POST /api/account");

    await submit(tab, "Ada");

    expect(
      recorder.requests.find(({ method, path }) => method === "POST" && path === "/api/account")
        ?.body,
    ).toMatchObject({ username: "Ada", noticeDate: LAST_CHANGED.date, toldAboutProfile: true });
    expect(heading(tab)).toBe("Konto");
    expect(signedInName(tab)).toBe("Ada");
    expect(read(storage, "akle:account").username).toBe("Ada");
    expect(read(storage, "akle:history")[55]).toMatchObject({
      sent: { answer: "accepted" },
      synced: true,
    });
  });

  test("a free Smeknamn is suggested; a taken or refused name says so, with Slumpa beside it", async () => {
    const server = api();
    await accountOf(server, "Bo");
    await server.submit([]);
    await server.send("PUT", "/api/player/nickname", {
      body: JSON.stringify({ nickname: "Rallaren" }),
      headers: { "Akle-Player-Id": PLAYER_ID, "Content-Type": "application/json" },
    });
    const storage = memoryStorage();
    keep(storage, "akle:player", PLAYER_ID);
    const recorder = recordingFetch(server);
    const tab = await openAccountPage(recorder, storage);

    await logIn(tab, server, "ada@example.com");
    expect(field(tab).value).toBe("Rallaren");

    await submit(tab, "bo");
    expect(alert(tab)).toBe("Namnet är upptaget. Välj ett annat.");
    expect(document.activeElement).toBe(field(tab));
    expect(field(tab).getAttribute("aria-invalid")).toBe("true");

    await submit(tab, "x");
    expect(alert(tab)).toBe("Användarnamnet behöver minst 2 tecken.");
    await submit(tab, "fitta");
    expect(alert(tab)).toBe("Det namnet går inte att använda. Välj ett annat.");

    await click(buttonNamed(tab, "🎲 Slumpa"));
    expect(alert(tab)).toBeUndefined();
    const suggested = field(tab).value;
    expect(suggested).not.toBe("fitta");
    await submit(tab, suggested);

    expect(signedInName(tab)).toBe(suggested);
    // The device's player is the account's now.
    expect(storage.getItem("akle:player")).toBeNull();
  });

  test("goes on after a reload without the code being checked again", async () => {
    const server = api();
    const sessionStorage = memoryStorage();
    const recorder = recordingFetch(server);
    const first = await openAccountPage(recorder, memoryStorage(), { sessionStorage });
    await submit(first, "ada@example.com");
    closeTabs();

    // The phone dropped the page while the player read their mail.
    const second = await openAccountPage(recorder, memoryStorage(), { sessionStorage });
    expect(heading(second)).toBe("Skriv in koden");
    await submit(second, lastCode(server));
    closeTabs();

    const third = await openAccountPage(recorder, memoryStorage(), { sessionStorage });
    expect(heading(third)).toBe("Skapa konto");
    await submit(third, "Ada");
    expect(heading(third)).toBe("Konto");
    expect(recorder.calls().filter((call) => call === "POST /api/login/verify")).toHaveLength(1);
    expect(sessionStorage.getItem("akle:login")).toBeNull();
  });

  test("the address is never kept, and an old login isn't resumed", async () => {
    const server = api();
    const sessionStorage = memoryStorage();
    const recorder = recordingFetch(server);
    const tab = await openAccountPage(recorder, memoryStorage(), { sessionStorage });
    await submit(tab, "ada@example.com");
    expect(sessionStorage.getItem("akle:login")).not.toContain("ada");
    closeTabs();

    const later = await openAccountPage(recorder, memoryStorage(), {
      sessionStorage,
      now: () => new Date(DEC_20 + 10 * MINUTE),
    });
    expect(heading(later)).toBe("Logga in eller skapa konto");
  });

  test("too long after the code, it asks for a new one", async () => {
    const server = api();
    const tab = await openAccountPage(recordingFetch(server));
    await logIn(tab, server, "ada@example.com");
    server.passTime(31 * MINUTE);

    await submit(tab, "Ada");

    expect(heading(tab)).toBe("Logga in eller skapa konto");
    expect(notice(tab)).toBe("Koden gäller inte längre. Skicka en ny för att fortsätta.");
  });
});

describe("asking for a code", () => {
  test.each([
    ["inte en adress", undefined, "Skriv en giltig mejladress."],
    ["", undefined, "Skriv en giltig mejladress."],
    [
      "ada@example.com",
      new Response(null, { status: 422 }),
      "Det går inte att skicka mejl till den adressen. Använd en annan.",
    ],
    [
      "ada@example.com",
      new Response(null, { status: 503 }),
      "Vi kan inte skicka koder just nu. Försök igen senare. Spelet fungerar som vanligt.",
    ],
    [
      "ada@example.com",
      new Response(null, { status: 429, headers: { "Retry-After": "1500" } }),
      "Du har bett om många koder. Vänta en stund och försök igen.",
    ],
    [
      "ada@example.com",
      new Response(null, { status: 429, headers: { "Retry-After": "80000" } }),
      "Du har bett om många koder. Försök igen i morgon.",
    ],
  ])("%p answered with %p", async (address, answer, message) => {
    const recorder = recordingFetch(api());
    const tab = await openAccountPage(recorder);
    recorder.intercept = () => answer;

    await submit(tab, address);

    expect(alert(tab)).toBe(message);
    expect(document.activeElement).toBe(field(tab));
    expect(heading(tab)).toBe("Logga in eller skapa konto");
  });
});

describe("giving the code", () => {
  test("a wrong one can be tried again, until a new one is needed", async () => {
    const server = api();
    await accountOf(server, "ada");
    const recorder = recordingFetch(server);
    const tab = await openAccountPage(recorder);
    await submit(tab, "ada@example.com");
    const wrong = lastCode(server) === "00000000" ? "00000001" : "00000000";

    await submit(tab, "1234");
    expect(alert(tab)).toBe("Koden har 8 siffror.");
    expect(recorder.calls()).not.toContain("POST /api/login/verify");

    for (let attempt = 1; attempt <= 5; attempt++) {
      await submit(tab, wrong);
      expect(alert(tab)).toBe("Koden stämmer inte. Försök igen.");
    }
    expect(hasButton(tab, "Skicka en ny kod")).toBe(false);
    await submit(tab, lastCode(server));
    expect(alert(tab)).toBe("Koden gäller inte längre. Skicka en ny.");

    await click(buttonNamed(tab, "Skicka en ny kod"));
    expect(server.mailbox.sent.map(({ to }) => to)).toEqual(["ada@example.com", "ada@example.com"]);
    expect(tab.textContent).toContain("Ny kod skickad. Du kan skicka en till om 30\u00a0s.");
    expect(document.activeElement).toBe(field(tab));
    await submit(tab, wrong === lastCode(server) ? "00000002" : wrong);
    expect(alert(tab)).toBe("Koden stämmer inte. Använd den senaste koden.");
    await submit(tab, lastCode(server));
    expect(signedInName(tab)).toBe("ada");
  });

  test("a new one can be asked for after half a minute, or the address changed", async () => {
    let now = DEC_20;
    const server = api();
    const tab = await openAccountPage(recordingFetch(server), memoryStorage(), {
      now: () => new Date(now),
    });
    await submit(tab, "ada@example.com");
    expect(tab.textContent).toContain("Du kan skicka en ny om 30\u00a0s.");

    now += 30_000;
    await settle();
    expect(hasButton(tab, "Skicka en ny kod")).toBe(true);

    await click(buttonNamed(tab, "Byt adress"));
    expect(heading(tab)).toBe("Logga in eller skapa konto");
    expect(document.activeElement?.textContent).toBe("Logga in eller skapa konto");
    expect(field(tab).value).toBe("ada@example.com");
  });

  test("changed after a reload, the address has to be typed again, as it isn't kept", async () => {
    const recorder = recordingFetch(api());
    const sessionStorage = memoryStorage();
    const first = await openAccountPage(recorder, memoryStorage(), { sessionStorage });
    await submit(first, "ada@example.com");
    closeTabs();
    const second = await openAccountPage(recorder, memoryStorage(), { sessionStorage });

    await click(buttonNamed(second, "Byt adress"));

    expect(field(second).value).toBe("");
  });

  test("each step's heading takes the focus, but not the page's as it opens", async () => {
    const server = api();
    const tab = await openAccountPage(recordingFetch(server));
    expect(document.activeElement).toBe(document.body);

    await submit(tab, "ada@example.com");
    expect(document.activeElement?.textContent).toBe("Skriv in koden");
    await submit(tab, lastCode(server));
    expect(document.activeElement?.textContent).toBe("Skapa konto");
  });
});

describe("signing in to another account than the device last had", () => {
  /** A device with Ada's game on it, signed out of her account, logging in as Bo. */
  async function asBo() {
    const server = api();
    const ada = await accountOf(server, "Ada");
    await accountOf(server, "Bo");
    const storage = memoryStorage();
    keep(storage, "akle:last-account", { id: ada.id, username: "Ada" });
    keep(storage, "akle:history", { 55: { ...PLUS_ONE, sent: { answer: "accepted" } } });
    const recorder = recordingFetch(server);
    const tab = await openAccountPage(recorder, storage);
    await logIn(tab, server, "bo@example.com");
    return { server, storage, recorder, tab };
  }

  test("asks first, and says that Ada keeps what counts on the leaderboards", async () => {
    const { tab, storage } = await asBo();

    expect(heading(tab)).toBe("Slå ihop statistiken?");
    expect(tab.textContent).toContain("Enheten har statistik från Ada.");
    expect(tab.textContent).toContain(
      "Resorna läggs till i Bo. Det som redan finns på topplistorna ligger kvar under Ada. Går inte att ångra.",
    );
    expect(storage.getItem("akle:account")).toBeNull();
  });

  test("once Ada's account is deleted it asks all the same, without a name", async () => {
    const server = api();
    await accountOf(server, "Bo");
    const storage = memoryStorage();
    keep(storage, "akle:last-account", { deleted: true });
    keep(storage, "akle:history", { 55: PERFEKT });
    const tab = await openAccountPage(recordingFetch(server), storage);
    await logIn(tab, server, "bo@example.com");

    expect(tab.textContent).toContain("Enheten har statistik från ett konto som är raderat.");
    expect(tab.textContent).not.toContain("ligger kvar");
  });

  test("with only a daily trip left unfinished, it asks who goes on with that", async () => {
    const server = api();
    await accountOf(server, "Bo");
    const storage = memoryStorage();
    keep(storage, "akle:last-account", { id: "ada", username: "Ada" });
    keep(storage, "akle:game", { tripNumber: 56, guesses: ["0180"] });
    const tab = await openAccountPage(recordingFetch(server), storage);
    await logIn(tab, server, "bo@example.com");

    expect(heading(tab)).toBe("Spela vidare på resan?");
    expect(tab.textContent).toContain("Enheten har en påbörjad daglig resa från Ada.");
    expect(tab.textContent).toContain("Du spelar vidare på resan, och den räknas för Bo.");
    expect(tab.textContent).toContain(
      "Resan sparas undan och kommer tillbaka om du loggar ut samma dag.",
    );
    await click(buttonNamed(tab, "Spara undan"));
    expect(storage.getItem("akle:game")).toBeNull();
    await click(buttonNamed(tab, "Logga ut"));
    expect(read(storage, "akle:game").guesses).toEqual(["0180"]);
    expect(tab.textContent).not.toContain("undansparad");
  });

  describe("a daily trip that Ada left unfinished", () => {
    const DAY = 24 * 60 * MINUTE;

    /** Bo logs in on a page opened `openedAt`; the trip is that of DEC_20. */
    async function bosLogin(openedAt: number, history = {}) {
      const server = api();
      await accountOf(server, "Bo");
      const storage = memoryStorage();
      keep(storage, "akle:last-account", { id: "ada", username: "Ada" });
      keep(storage, "akle:game", { tripNumber: 56, guesses: ["B"] });
      keep(storage, "akle:history", history);
      const recorder = recordingFetch(server);
      const time = { now: openedAt };
      const open = () => openAccountPage(recorder, storage, { now: () => new Date(time.now) });
      const tab = await open();
      await logIn(tab, server, "bo@example.com");
      return { tab, time, open };
    }

    test("on an earlier day isn't asked about, as it can't be finished any more", async () => {
      const { tab } = await bosLogin(DEC_20 + DAY);

      expect(signedInName(tab)).toBe("Bo");
    });

    test("on an earlier day isn't mentioned beside statistics", async () => {
      const { tab } = await bosLogin(DEC_20 + DAY, { 55: PERFEKT });

      expect(heading(tab)).toBe("Slå ihop statistiken?");
      expect(tab.textContent).not.toContain("påbörjade");
      await click(buttonNamed(tab, "Slå ihop"));
      expect(signedInName(tab)).toBe("Bo");
    });

    test("is still there to finish when midnight passes before the answer", async () => {
      const { tab, time } = await bosLogin(DEC_20);
      expect(tab.textContent).toContain("Du spelar vidare på resan, och den räknas för Bo.");
      time.now += DAY;

      await click(buttonNamed(tab, "Spela vidare"));

      expect(signedInName(tab)).toBe("Bo");
      // An open page keeps the trip of the day it was opened.
      await click(tab.querySelector<HTMLElement>("h1 a")!);
      expect(tab.textContent).toContain("Dagens resa #56");
      expect(tab.textContent).toContain("gissning 2 av");
    });

    test("is no longer asked about when the page is opened again after midnight", async () => {
      const { time, open } = await bosLogin(DEC_20);
      closeTabs();
      time.now += DAY;

      const tab = await open();

      expect(signedInName(tab)).toBe("Bo");
    });
  });

  test("beside statistics, it says where the unfinished trip goes", async () => {
    const { tab, storage } = await asBo();
    expect(tab.textContent).not.toContain("påbörjade");
    keep(storage, "akle:game", { tripNumber: 56, guesses: ["0180"] });
    await tellOtherTabs("akle:account");

    expect(tab.textContent).toContain("Resorna, även den påbörjade, läggs till i Bo.");
    expect(tab.textContent).toContain(
      "Statistiken och den påbörjade resan sparas undan och kommer tillbaka när du loggar ut.",
    );
  });

  test("Slå ihop brings the history into the account, but not onto its leaderboards", async () => {
    const { tab, storage, server } = await asBo();

    await click(buttonNamed(tab, "Slå ihop"));

    expect(signedInName(tab)).toBe("Bo");
    expect(read(storage, "akle:history")[55]).toMatchObject({ ...PLUS_ONE, synced: true });
    expect(server.sqlite.query("SELECT COUNT(*) AS n FROM daily_results").get()).toEqual({ n: 0 });
  });

  test("a trip the server wouldn't take is said to go at sign-out", async () => {
    const { tab, storage } = await asBo();
    await click(buttonNamed(tab, "Håll isär"));
    expect(tab.textContent).not.toContain("har inte kunnat sparas i kontot");
    keep(storage, "akle:history", { 54: { ...PERFEKT, synced: "refused" } });
    await tellOtherTabs("akle:history");

    expect(tab.textContent).toContain(
      "Någon av dina dagliga resor har inte kunnat sparas i kontot. Den finns bara här och försvinner också.",
    );
  });

  test("Håll isär sets the device's own aside until sign-out, and says so", async () => {
    const { tab, storage } = await asBo();

    await click(buttonNamed(tab, "Håll isär"));
    expect(read(storage, "akle:history")).toEqual({});
    expect(tab.textContent).toContain(
      "Enhetens egen statistik är undansparad och kommer tillbaka när du loggar ut. En daglig resa som du har börjat på försvinner då.",
    );

    await click(buttonNamed(tab, "Logga ut"));
    expect(notice(tab)).toBe("Du är utloggad. Enheten visar sin egen statistik igen.");
    expect(read(storage, "akle:history")[55]).toMatchObject(PLUS_ONE);
    expect(hasButton(tab, "Fortsätt utan konto")).toBe(false);
  });

  test("deleting the account with the device's own set aside takes an unfinished daily trip too, and says so", async () => {
    const { tab, storage } = await asBo();
    await click(buttonNamed(tab, "Håll isär"));
    keep(storage, "akle:game", { tripNumber: 56, guesses: ["0180"] });

    await openSettings(tab);
    await click(buttonNamed(tab, "Radera kontot"));
    const dialog = tab.querySelector("dialog")!;
    expect(dialog.textContent).toContain(
      "Enheten visar sin egen statistik igen, och en daglig resa som du har börjat på försvinner.",
    );
    await click(buttonNamed(dialog, "Radera kontot"));

    expect(notice(tab)).toBe("Kontot är raderat. Enheten visar sin egen statistik igen.");
    expect(storage.getItem("akle:game")).toBeNull();
  });

  test("Avbryt ends the session and changes nothing on the device", async () => {
    const { tab, storage, recorder } = await asBo();

    await click(buttonNamed(tab, "Avbryt och logga ut"));

    expect(heading(tab)).toBe("Logga in eller skapa konto");
    expect(notice(tab)).toBe("Inloggningen är avbruten.");
    expect(recorder.cookie).toBeUndefined();
    expect(Object.keys(read(storage, "akle:history"))).toEqual(["55"]);
  });

  test("answered after another tab cancelled the login, it says so and changes nothing", async () => {
    const { tab, storage, recorder } = await asBo();
    const otherTab = { storage, ...globalStatsOver(storage, recorder.fetch) };
    const { id } = await (await recorder.fetch("/api/account")).json();
    await cancelSignIn(otherTab, { id, username: "Bo" });
    const before = read(storage, "akle:history");

    await click(buttonNamed(tab, "Slå ihop"));

    expect(heading(tab)).toBe("Logga in eller skapa konto");
    expect(notice(tab)).toBe("Inloggningen har ändrats i en annan flik.");
    expect(read(storage, "akle:history")).toEqual(before);
    expect(storage.getItem("akle:account")).toBeNull();
  });

  test("answered after the device got another account's statistics, it asks anew", async () => {
    const { tab, storage } = await asBo();
    keep(storage, "akle:last-account", { id: "cia", username: "Cia" });

    await click(buttonNamed(tab, "Slå ihop"));

    expect(heading(tab)).toBe("Slå ihop statistiken?");
    expect(notice(tab)).toBe("Inloggningen har ändrats i en annan flik.");
    expect(tab.textContent).toContain("Enheten har statistik från Cia.");
    expect(storage.getItem("akle:account")).toBeNull();
  });

  test("an open question follows what another tab does to the device", async () => {
    const { tab, storage } = await asBo();
    keep(storage, "akle:account", { id: "cia", username: "Cia", historyRevision: null });
    await tellOtherTabs("akle:account");

    expect(tab.textContent).toContain("Enheten har statistik från Cia.");
  });

  test("answered without the server it stays, and can be answered again", async () => {
    const { tab, recorder } = await asBo();
    recorder.intercept = () => {
      throw new TypeError("Failed to fetch");
    };
    await click(buttonNamed(tab, "Slå ihop"));
    expect(alert(tab)).toBe("Det gick inte att logga in just nu. Försök igen.");

    recorder.intercept = undefined;
    await click(buttonNamed(tab, "Slå ihop"));
    expect(signedInName(tab)).toBe("Bo");
  });

  test("a failed answer after a failed cancel says what went wrong last", async () => {
    const { tab, recorder } = await asBo();
    recorder.intercept = () => {
      throw new TypeError("Failed to fetch");
    };
    await click(buttonNamed(tab, "Avbryt och logga ut"));
    expect(alert(tab)).toBe("Det gick inte att avbryta just nu. Försök igen.");

    await click(buttonNamed(tab, "Slå ihop"));

    expect(alert(tab)).toBe("Det gick inte att logga in just nu. Försök igen.");
  });

  test("cut short by a reload, the question comes back", async () => {
    const { recorder, storage } = await asBo();
    closeTabs();

    const tab = await openAccountPage(recorder, storage);

    expect(heading(tab)).toBe("Slå ihop statistiken?");
  });
});

test("a sign-in cut short with nothing to ask finishes by itself", async () => {
  const server = api();
  const ada = await accountOf(server, "Ada");
  const storage = memoryStorage();

  const tab = await openAccountPage(recordingFetch(server, { cookie: ada.cookie }), storage);

  expect(signedInName(tab)).toBe("Ada");
  expect(read(storage, "akle:account").id).toBe(ada.id);
});

test("without room in the browser it says so, and can be tried again", async () => {
  const server = api();
  const ada = await accountOf(server, "Ada");
  const inner = memoryStorage();
  let full = true;
  const storage: KeyValueStorage = {
    ...inner,
    setItem(key, value) {
      if (full) throw new Error("QuotaExceededError");
      inner.setItem(key, value);
    },
  };
  const tab = await openAccountPage(recordingFetch(server, { cookie: ada.cookie }), storage);
  expect(heading(tab)).toBe("Webbläsaren har inte plats");

  full = false;
  await click(buttonNamed(tab, "Försök igen"));

  expect(heading(tab)).toBe("Konto");
});

describe("the account", () => {
  async function asAda(props: Parameters<typeof openTab>[2] = {}) {
    const server = api();
    const ada = await accountOf(server, "Ada");
    const storage = signedInTo(ada);
    const recorder = recordingFetch(server, { cookie: ada.cookie });
    const tab = await openAccountPage(recorder, storage, props);
    return { server, ada, storage, recorder, tab };
  }

  const tabs = (tab: HTMLElement) =>
    [...tab.querySelectorAll<HTMLElement>(".account-tabs a")].map((link) => [
      link.textContent,
      link.getAttribute("aria-current"),
    ]);
  const shown = (tab: HTMLElement) =>
    tab.querySelector(".account-panel:not([hidden]) h3")?.textContent;

  test.each(["/konto", "/konto/vanner", "/konto/vanner/"])(
    "%s opens on the friends",
    async (path) => {
      const { tab } = await asAda({ path });

      expect(heading(tab)).toBe("Konto");
      expect(tabs(tab)).toEqual([
        ["Vänner", "page"],
        ["Inställningar", null],
      ]);
      expect(shown(tab)).toBe("Vänner");
    },
  );

  test("/konto/installningar opens on the settings", async () => {
    const { tab } = await asAda({ path: "/konto/installningar" });

    expect(document.title).toBe("Åkle – Konto");
    expect(tabs(tab)).toEqual([
      ["Vänner", null],
      ["Inställningar", "page"],
    ]);
    expect(shown(tab)).toBe("Profil");
  });

  test("changing tab changes the address and nothing else on the page, as does Back", async () => {
    dom.window.history.replaceState(null, "", "/konto");
    const { tab, recorder } = await asAda();
    const friend = field(tab);
    const calls = recorder.calls().length;

    await openSettings(tab);
    expect(dom.window.location.pathname).toBe("/konto/installningar");
    expect(shown(tab)).toBe("Profil");

    await act(async () => {
      dom.window.history.replaceState(null, "", "/konto");
      dom.window.dispatchEvent(new dom.window.PopStateEvent("popstate"));
    });
    expect(shown(tab)).toBe("Vänner");
    expect(field(tab)).toBe(friend);
    expect(recorder.calls()).toHaveLength(calls);
  });

  test("logging in at the settings' address leads to them", async () => {
    const server = api();
    await accountOf(server, "ada");
    const tab = await openAccountPage(recordingFetch(server), memoryStorage(), {
      path: "/konto/installningar",
    });
    expect(heading(tab)).toBe("Logga in eller skapa konto");

    await logIn(tab, server, "ada@example.com");

    expect(shown(tab)).toBe("Profil");
  });

  test("the username can be changed, with the rules as at sign-up", async () => {
    const { server, storage, tab } = await asAda();
    await accountOf(server, "Bo");

    const settings = await openSettings(tab);
    await click(buttonNamed(settings, "Ändra användarnamn"));
    expect(document.activeElement).toBe(field(settings));
    expect(field(settings).value).toBe("Ada");
    expect(settings.textContent).toContain(
      "Gamla länkar till din profil slutar fungera när du byter namn.",
    );
    await submit(settings, "Bo");
    expect(alert(settings)).toBe("Namnet är upptaget. Välj ett annat.");
    await submit(settings, "Ada Åkare");

    expect(signedInName(tab)).toBe("Ada Åkare");
    expect(notice(tab)).toBe("Användarnamnet är sparat.");
    expect(document.activeElement?.textContent).toBe("Ändra");
    expect(read(storage, "akle:account").username).toBe("Ada Åkare");
  });

  test("a slow change of username keeps what was changed meanwhile", async () => {
    const { recorder, tab } = await asAda();
    const settings = await openSettings(tab);
    const statistics = settings.querySelector<HTMLElement>(
      '[aria-label="Vem ser din statistik?"]',
    )!;
    const sent = Promise.withResolvers<undefined>();
    recorder.intercept = ({ path }) =>
      path === "/api/account/username" ? sent.promise : undefined;

    await click(buttonNamed(settings, "Ändra användarnamn"));
    await submit(settings, "Ada Åkare");
    await click(buttonNamed(statistics, "Alla"));
    sent.resolve(undefined);
    await settle();

    expect(signedInName(tab)).toBe("Ada Åkare");
    expect(statistics.querySelector('[aria-pressed="true"]')?.textContent).toBe("Alla");
  });

  test("the other devices can be signed out", async () => {
    const { server, tab, recorder, storage } = await asAda();
    await accountOf(server, "Ada");
    closeTabs();
    const again = await openAccountPage(recorder, storage);
    expect(tab.isConnected).toBe(false);
    expect(again.textContent).toContain("Inloggad på 2 enheter");

    await openSettings(again);
    await click(buttonNamed(again, "Logga ut de andra enheterna"));

    expect(again.textContent).toContain("Inloggad bara på den här enheten");
    expect(notice(again)).toBe("Alla andra enheter är utloggade.");
  });

  test("signing out keeps the statistics, and the icon while accounts are open", async () => {
    const { storage, tab, recorder } = await asAda();
    keep(storage, "akle:history", { 55: PERFEKT });

    await click(buttonNamed(tab, "Logga ut"));

    expect(heading(tab)).toBe("Logga in eller skapa konto");
    expect(notice(tab)).toBe("Du är utloggad. Statistiken på enheten finns kvar.");
    expect(document.activeElement?.textContent).toBe("Logga in eller skapa konto");
    expect(storage.getItem("akle:account")).toBeNull();
    expect(recorder.cookie).toBeUndefined();
    expect(Object.keys(read(storage, "akle:history"))).toEqual(["55"]);
  });

  test("a sign-out that didn't reach the server leaves the player signed in", async () => {
    const { storage, tab, recorder } = await asAda();
    recorder.intercept = () => {
      throw new TypeError("Failed to fetch");
    };

    await click(buttonNamed(tab, "Logga ut"));

    expect(alert(tab)).toBe(
      "Det gick inte att logga ut just nu, så du är fortfarande inloggad. Försök igen.",
    );
    expect(storage.getItem("akle:account")).not.toBeNull();
  });

  test("with a result that can't be sent it says so, and lets the player leave all the same", async () => {
    const { storage, tab, recorder } = await asAda({ globalStatsOpen: false });
    keep(storage, "akle:history", { 55: PERFEKT });
    recorder.intercept = ({ path }) =>
      path === "/api/results" ? new Response(null, { status: 500 }) : undefined;
    expect(hasButton(tab, "Logga ut ändå")).toBe(false);

    await click(buttonNamed(tab, "Logga ut"));

    expect(alert(tab)).toBe(
      "Alla resultat har inte skickats än, så du är fortfarande inloggad. Vänta en stund och välj Logga ut igen, så försöker vi skicka dem först. Väljer du Logga ut ändå kommer de aldrig med på topplistorna.",
    );
    await click(buttonNamed(tab, "Logga ut ändå"));
    expect(notice(tab)).toBe("Du är utloggad. Statistiken på enheten finns kvar.");
    expect(storage.getItem("akle:account")).toBeNull();
  });

  test("everything can be exported to a file", async () => {
    const saved: { name: string; contents: string }[] = [];
    const { tab } = await asAda({ saveFile: (name, contents) => saved.push({ name, contents }) });

    await openSettings(tab);
    await click(buttonNamed(tab, "Exportera"));

    expect(saved.map(({ name }) => name)).toEqual(["akle-konto.json"]);
    expect(JSON.parse(saved[0]!.contents).account.username).toBe("Ada");
  });

  const dialog = (tab: HTMLElement) => tab.querySelector<HTMLElement>("dialog")!;

  test("deleting it soon after logging in takes one confirmation", async () => {
    const { storage, tab, server } = await asAda();

    await openSettings(tab);
    await click(buttonNamed(tab, "Radera kontot"));
    expect(dialog(tab).textContent).toContain("Det går inte att ångra.");
    expect(dialog(tab).textContent).not.toContain("börjat på försvinner");
    await click(buttonNamed(dialog(tab), "Radera kontot"));

    expect(notice(tab)).toBe("Kontot är raderat. Statistiken på enheten finns kvar.");
    expect(heading(tab)).toBe("Logga in eller skapa konto");
    expect(storage.getItem("akle:account")).toBeNull();
    expect(server.sqlite.query("SELECT COUNT(*) AS n FROM accounts").get()).toEqual({ n: 0 });
  });

  test("deleted without room on the device, the page says so and lets the player finish", async () => {
    const { storage, tab, server } = await asAda();
    const { setItem } = storage;
    storage.setItem = (key, value) => {
      if (key === "akle:last-account") throw new Error("QuotaExceededError");
      setItem(key, value);
    };

    await openSettings(tab);
    await click(buttonNamed(tab, "Radera kontot"));
    await click(buttonNamed(dialog(tab), "Radera kontot"));

    expect(server.sqlite.query("SELECT COUNT(*) AS n FROM accounts").get()).toEqual({ n: 0 });
    expect(heading(tab)).toBe("Kontot är raderat");
    expect(notice(tab)).toBe("");
    expect(tab.textContent).toContain(
      "Webbläsaren hade inte plats för att ta bort kontot från den här enheten också. Frigör utrymme och välj Fortsätt utan konto.",
    );
    storage.setItem = setItem;
    await click(buttonNamed(tab, "Fortsätt utan konto"));
    expect(heading(tab)).toBe("Logga in eller skapa konto");
    expect(storage.getItem("akle:account")).toBeNull();
  });

  test("later it needs a code to the account's own address", async () => {
    const { tab, server } = await asAda();
    await accountOf(server, "Bo");
    server.passTime(11 * MINUTE);

    await openSettings(tab);
    await click(buttonNamed(tab, "Radera kontot"));
    await click(buttonNamed(dialog(tab), "Radera kontot"));
    expect(dialog(tab).textContent).toContain("Bekräfta att det är du");
    await logIn(dialog(tab), server, "bo@example.com");

    // The code was right, and is used up, but it's Bo's.
    expect(dialog(tab).querySelector('[role="alert"]')?.textContent).toBe(
      "Den adressen hör inte till kontot. Skriv adressen du loggar in med, så skickar vi en ny kod.",
    );
    expect(document.activeElement).toBe(field(dialog(tab)));
    expect(field(dialog(tab)).value).toBe("");
    await submit(dialog(tab), "adda@example.com");
    await click(buttonNamed(dialog(tab), "Byt adress"));
    expect(field(dialog(tab)).value).toBe("adda@example.com");
    await logIn(dialog(tab), server, "ada@example.com");

    expect(notice(tab)).toBe("Kontot är raderat. Statistiken på enheten finns kvar.");
    expect(
      server.sqlite.query("SELECT COUNT(*) AS n FROM accounts WHERE username_key = 'bo'").get(),
    ).toEqual({ n: 1 });
  });
});

describe("changing the email address", () => {
  const LATER = "Det tog för lång tid, så mejladressen är inte bytt. Bekräfta igen att det är du.";

  async function asAda() {
    const server = api();
    const ada = await accountOf(server, "Ada");
    const recorder = recordingFetch(server, { cookie: ada.cookie });
    const open = async () => {
      const tab = await openAccountPage(recorder, signedInTo(ada));
      await openSettings(tab);
      return tab;
    };
    return { server, ada, recorder, open, tab: await open() };
  }

  const news = (tab: HTMLElement) =>
    tab.querySelector('[aria-labelledby="account-email"] [role="status"]')?.textContent;
  const dialog = (tab: HTMLElement) => tab.querySelector<HTMLElement>("dialog")!;
  const openDialog = async (tab: HTMLElement) => {
    const button = buttonNamed(tab, "Ändra mejladress");
    button.focus();
    await click(button);
    return dialog(tab);
  };
  /** Opens the dialog and confirms with a code to the old address. */
  const confirmed = async (tab: HTMLElement, server: Server) => {
    const opened = await openDialog(tab);
    await logIn(opened, server, "ada@example.com");
    return opened;
  };
  /** The account the address logs in to on another device, or nothing. */
  async function accountAt(server: Server, email: string) {
    const other = await openAccountPage(recordingFetch(server));
    await logIn(other, server, email);
    return signedInName(other);
  }

  test("confirms with the old address, then moves the login to the new one", async () => {
    const { server, tab } = await asAda();

    const opened = await openDialog(tab);
    expect(opened.textContent).toContain("Bekräfta att det är du");
    expect(opened.textContent).toContain(
      "Du behöver komma åt din nuvarande mejladress för att byta den.",
    );
    await logIn(opened, server, "ada@example.com");
    expect(opened.querySelector("h2")?.textContent).toBe("Ny mejladress");
    expect(document.activeElement).toBe(field(opened));
    await submit(opened, "ny@example.com");
    expect(server.mailbox.sent.at(-1)!.to).toBe("ny@example.com");
    expect(hasButton(opened, "Byt mejladress")).toBe(true);
    await submit(opened, lastCode(server));

    expect(dialog(tab)).toBeNull();
    expect(news(tab)).toBe("Mejladressen är bytt. Logga in med den nya nästa gång.");
    expect(document.activeElement).toBe(buttonNamed(tab, "Ändra mejladress"));
    closeTabs();
    expect(await accountAt(server, "ny@example.com")).toBe("Ada");
    closeTabs();
    expect(await accountAt(server, "ada@example.com")).toBeUndefined();
  });

  test("with other devices signed in, says that they still are", async () => {
    const { server, open } = await asAda();
    await accountOf(server, "Ada");
    closeTabs();
    const tab = await open();

    await logIn(await confirmed(tab, server), server, "ny@example.com");

    expect(news(tab)).toBe(
      "Mejladressen är bytt. Logga in med den nya nästa gång. Dina andra enheter är fortfarande inloggade. Du kan logga ut dem under Enheter.",
    );
    await click(buttonNamed(tab, "Logga ut de andra enheterna"));
    expect(news(tab)).toBe("Mejladressen är bytt. Logga in med den nya nästa gång.");
  });

  test("another account's address, or the one it has, asks for another", async () => {
    const { server, tab } = await asAda();
    await accountOf(server, "Bo");
    const opened = await confirmed(tab, server);

    await logIn(opened, server, "bo@example.com");
    expect(opened.querySelector('[role="alert"]')?.textContent).toBe(
      "Adressen hör redan till ett annat konto. Inget har ändrats. Använd en annan.",
    );
    expect(document.activeElement).toBe(field(opened));
    expect(field(opened).value).toBe("bo@example.com");

    await logIn(opened, server, "ada@example.com");
    expect(opened.querySelector('[role="alert"]')?.textContent).toBe(
      "Det är redan kontots adress. Skriv den nya.",
    );

    await logIn(opened, server, "ny@example.com");
    expect(dialog(tab)).toBeNull();
  });

  test("the address can be corrected, and a wrong code tried again", async () => {
    const { server, tab } = await asAda();
    const opened = await confirmed(tab, server);
    await submit(opened, "nu@example.com");

    await click(buttonNamed(opened, "Skriv en annan adress"));
    expect(field(opened).value).toBe("nu@example.com");
    await submit(opened, "ny@example.com");
    await submit(opened, lastCode(server) === "00000000" ? "00000001" : "00000000");
    expect(opened.querySelector('[role="alert"]')?.textContent).toBe(
      "Koden stämmer inte. Försök igen.",
    );
    await submit(opened, lastCode(server));

    expect(dialog(tab)).toBeNull();
  });

  test("too long after confirming, it asks again and remembers the new address", async () => {
    const { server, tab } = await asAda();
    const opened = await confirmed(tab, server);
    server.passTime(9 * MINUTE);
    await submit(opened, "ny@example.com");
    server.passTime(2 * MINUTE);

    await submit(opened, lastCode(server));

    expect(opened.querySelector("h2")?.textContent).toBe("Bekräfta att det är du");
    expect(opened.querySelector('[role="alert"]')?.textContent).toBe(LATER);
    await logIn(opened, server, "ada@example.com");
    expect(opened.querySelector('[role="alert"]')).toBeNull();
    expect(field(opened).value).toBe("ny@example.com");
    await logIn(opened, server, "ny@example.com");
    expect(news(tab)).toStartWith("Mejladressen är bytt.");
  });

  test("a failing server says that the address isn't changed, and the code can be sent again", async () => {
    const { server, tab, recorder } = await asAda();
    const opened = await confirmed(tab, server);
    await submit(opened, "ny@example.com");
    recorder.intercept = ({ path }) =>
      path === "/api/account/email" ? new Response(null, { status: 500 }) : undefined;

    await submit(opened, lastCode(server));
    expect(opened.querySelector('[role="alert"]')?.textContent).toBe(
      "Det går inte att byta mejladress just nu. Försök igen senare.",
    );

    recorder.intercept = undefined;
    await submit(opened, lastCode(server));
    expect(dialog(tab)).toBeNull();
  });

  test("a session that ended shows as signed out", async () => {
    const { server, tab } = await asAda();
    const opened = await confirmed(tab, server);
    await submit(opened, "ny@example.com");
    server.sqlite.run("DELETE FROM sessions");

    await submit(opened, lastCode(server));

    expect(heading(tab)).toBe("Du är utloggad");
  });
});

test("closing the dialog while the code is checked deletes nothing", async () => {
  const server = api();
  const ada = await accountOf(server, "Ada");
  const recorder = recordingFetch(server, { cookie: ada.cookie });
  const tab = await openAccountPage(recorder, signedInTo(ada));
  server.passTime(11 * MINUTE);
  await openSettings(tab);
  await click(buttonNamed(tab, "Radera kontot"));
  const dialog = tab.querySelector("dialog")!;
  await click(buttonNamed(dialog, "Radera kontot"));
  await submit(dialog, "ada@example.com");
  let checkCode = () => {};
  recorder.intercept = ({ path }) =>
    path === "/api/login/verify"
      ? new Promise((resolve) => (checkCode = () => resolve(undefined)))
      : undefined;
  await submit(dialog, lastCode(server));

  await click(tab.querySelector<HTMLElement>('dialog [aria-label="Stäng"]')!);
  checkCode();
  await settle();

  expect(heading(tab)).toBe("Konto");
  expect(server.sqlite.query("SELECT COUNT(*) AS n FROM accounts").get()).toEqual({ n: 1 });
});

describe("once the session is over", () => {
  async function ended() {
    const server = api();
    const ada = await accountOf(server, "Ada");
    const storage = signedInTo(ada);
    keep(storage, "akle:history", { 55: PERFEKT });
    const recorder = recordingFetch(server);
    return { server, storage, recorder, tab: await openAccountPage(recorder, storage) };
  }

  test("the same account signs in again without a question", async () => {
    const { server, tab } = await ended();
    expect(heading(tab)).toBe("Du är utloggad");
    expect(tab.textContent).toContain("Logga in på Ada igen för att fortsätta synka.");

    await logIn(tab, server, "ada@example.com");

    expect(signedInName(tab)).toBe("Ada");
  });

  test("Fortsätt utan konto leaves the account and keeps the statistics", async () => {
    const { tab, storage } = await ended();
    expect(tab.textContent).toContain("Statistiken på enheten finns kvar.");

    await click(buttonNamed(tab, "Fortsätt utan konto"));

    expect(heading(tab)).toBe("Logga in eller skapa konto");
    expect(document.activeElement?.textContent).toBe("Logga in eller skapa konto");
    expect(storage.getItem("akle:account")).toBeNull();
    expect(Object.keys(read(storage, "akle:history"))).toEqual(["55"]);
  });

  test("says first what Fortsätt utan konto would lose, and not when it loses nothing", async () => {
    const { tab, storage, server } = await ended();
    expect(tab.textContent).toContain(
      "Resultat som inte har skickats kommer aldrig med på topplistorna.",
    );
    closeTabs();
    keep(storage, "akle:history", { 55: { ...PERFEKT, sent: { answer: "accepted" } } });

    const again = await openAccountPage(recordingFetch(server), storage);

    expect(hasButton(again, "Fortsätt utan konto")).toBe(true);
    expect(again.textContent).not.toContain("Det finns resultat");
  });

  test("with the device's own set aside, unsynced trips are said to be lost", async () => {
    const server = api();
    const bo = await accountOf(server, "Bo");
    const storage = memoryStorage();
    keep(storage, "akle:history", { 55: PERFEKT });
    const recorder = recordingFetch(server, { cookie: bo.cookie });
    const device = { storage, ...globalStatsOver(storage, recorder.fetch) };
    await completeSignIn(device, bo, { how: "keep-apart", question: undefined });
    keep(storage, "akle:history", { 54: PLUS_ONE });
    const tab = await openAccountPage(recorder, storage, { globalStatsOpen: false });
    server.sqlite.run("DELETE FROM sessions");

    await click(buttonNamed(tab, "Logga ut"));

    // Signing out would have lost it without a word.
    expect(heading(tab)).toBe("Du är utloggad");
    expect(tab.textContent).toContain("Resultat som inte har synkats går förlorade.");
    await click(buttonNamed(tab, "Fortsätt utan konto"));
    expect(Object.keys(read(storage, "akle:history"))).toEqual(["55"]);
  });

  test("without room to bring the device's own back it says so, and can be tried again", async () => {
    const server = api();
    const inner = signedInTo(await accountOf(server, "Ada"));
    keep(inner, "akle:set-aside", [{ history: { 55: PERFEKT }, trips: [], itineraries: [] }]);
    let full = true;
    const storage: KeyValueStorage = {
      ...inner,
      setItem(key, value) {
        if (full && key === "akle:history") throw new Error("QuotaExceededError");
        inner.setItem(key, value);
      },
    };
    const tab = await openAccountPage(recordingFetch(server), storage);

    await click(buttonNamed(tab, "Fortsätt utan konto"));
    await settle();

    expect(alert(tab)).toBe(
      "Webbläsaren har inte plats för att ta tillbaka statistiken. Frigör utrymme och försök igen.",
    );
    full = false;
    await click(buttonNamed(tab, "Fortsätt utan konto"));
    expect(heading(tab)).toBe("Logga in eller skapa konto");
    expect(Object.keys(read(storage, "akle:history"))).toEqual(["55"]);
  });

  test("a game finished in another tab since the page opened is told of before it is lost", async () => {
    const { tab, storage } = await ended();
    closeTabs();
    keep(storage, "akle:history", {});
    const again = await openAccountPage(recordingFetch(api()), storage);
    expect(tab.isConnected).toBe(false);
    expect(again.textContent).not.toContain("Det finns resultat");
    keep(storage, "akle:history", { 55: PERFEKT });

    await click(buttonNamed(again, "Fortsätt utan konto"));

    expect(again.textContent).toContain(
      "Resultat som inte har skickats kommer aldrig med på topplistorna.",
    );
    expect(storage.getItem("akle:account")).not.toBeNull();
    await click(buttonNamed(again, "Fortsätt utan konto"));
    expect(storage.getItem("akle:account")).toBeNull();
  });

  test("a page left open finds out from an action, and from another tab", async () => {
    const server = api();
    const ada = await accountOf(server, "Ada");
    const storage = signedInTo(ada);
    const recorder = recordingFetch(server, { cookie: ada.cookie });
    const tab = await openAccountPage(recorder, storage);

    server.sqlite.run("DELETE FROM sessions");
    await openSettings(tab);
    await click(buttonNamed(tab, "Exportera"));
    expect(heading(tab)).toBe("Du är utloggad");

    storage.removeItem("akle:account");
    await tellOtherTabs("akle:account");
    expect(heading(tab)).toBe("Logga in eller skapa konto");
  });
});

test("signed out with statistics still set aside, Fortsätt utan konto brings them back", async () => {
  const server = api();
  const storage = memoryStorage();
  keep(storage, "akle:history", { 55: PERFEKT });
  const recorder = recordingFetch(server);
  // Two accounts have kept apart from what was on the device; the second has signed out.
  for (const name of ["Bo", "Ceta"]) {
    const account = await accountOf(server, name);
    recorder.cookie = account.cookie;
    const device = { storage, ...globalStatsOver(storage, recorder.fetch) };
    await completeSignIn(device, account, {
      how: "keep-apart",
      question: mergeQuestion(storage, account),
    });
  }
  const tab = await openAccountPage(recorder, storage);
  await click(buttonNamed(tab, "Logga ut"));
  expect(tab.textContent).toContain("Enhetens egen statistik kommer tillbaka.");

  await click(buttonNamed(tab, "Fortsätt utan konto"));

  expect(Object.keys(read(storage, "akle:history"))).toEqual(["55"]);
  expect(hasButton(tab, "Fortsätt utan konto")).toBe(false);
});
