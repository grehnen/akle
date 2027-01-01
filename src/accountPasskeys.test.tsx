import { afterEach, beforeEach, describe, expect, spyOn, test } from "bun:test";
import { act } from "react";
import { memoryStorage } from "./progress/storage";
import { api, TEST_SITE } from "./server/testApi";
import { buttonNamed, recordingFetch, setUpAppPage } from "./testSupport/appPage";
import { installBrowserPasskeys } from "./testSupport/browserPasskeys";

const { dom, openTab, closeTabs, click, settle } = await setUpAppPage();

const MINUTE = 60_000;

let browser: ReturnType<typeof installBrowserPasskeys>;
beforeEach(() => {
  browser = installBrowserPasskeys(TEST_SITE);
});
afterEach(() => browser.restore());

const section = (tab: HTMLElement) =>
  tab.querySelector<HTMLElement>('[aria-labelledby="account-passkeys"]');
const dialog = (tab: HTMLElement) => tab.querySelector<HTMLElement>("dialog")!;
const alert = (within: HTMLElement) => within.querySelector('[role="alert"]')?.textContent;
const news = (tab: HTMLElement) => section(tab)?.querySelector('[role="status"]')?.textContent;
const heading = (tab: HTMLElement) => tab.querySelector(".account-page h2")?.textContent;
const signedInName = (tab: HTMLElement) =>
  tab.querySelector(".account-identity strong")?.textContent;
const hasButton = (within: HTMLElement, name: string) =>
  [...within.querySelectorAll("button")].some(
    (button) => button.textContent === name || button.ariaLabel === name,
  );

/** Opens the tab the account's passkeys are in. */
const openSettings = (tab: HTMLElement) =>
  click(tab.querySelector<HTMLElement>('.account-tabs a[href="/konto/installningar"]')!);

async function submit(within: HTMLElement, value: string) {
  const setValue = Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, "value");
  const input = within.querySelector<HTMLInputElement>(".account-field input")!;
  await act(async () => {
    setValue?.set?.call(input, value);
    input.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
  });
  await click(input.form!.querySelector<HTMLElement>('button[type="submit"]')!);
}

/** Presses a button that has the focus, as a player does. */
async function press(button: HTMLElement) {
  button.focus();
  await click(button);
}

const asAda = () => signedInAs("Ada");

async function signedInAs(username: string, server = api()) {
  const account = await server.signIn(username);
  const storage = memoryStorage();
  storage.setItem(
    "akle:account",
    JSON.stringify({ id: account.id, username, historyRevision: null }),
  );
  const recorder = recordingFetch(server, { cookie: account.cookie });
  const open = () => openTab(storage, recorder.fetch, { path: "/konto", accountsOpen: true });
  const tab = await open();
  await openSettings(tab);
  return { server, recorder, open, tab };
}

/** A signed-out browser on /konto. */
async function signedOut(server: ReturnType<typeof api>) {
  const recorder = recordingFetch(server);
  const tab = await openTab(memoryStorage(), recorder.fetch, {
    path: "/konto",
    accountsOpen: true,
  });
  return { recorder, tab };
}

describe("passkeys on the account", () => {
  test("one can be added soon after logging in, and is listed", async () => {
    const { tab } = await asAda();
    expect(section(tab)?.querySelectorAll("li")).toHaveLength(0);

    await press(buttonNamed(tab, "Lägg till passkey"));

    expect(news(tab)).toBe("Passkeyn är tillagd.");
    expect(section(tab)?.querySelectorAll("li")).toHaveLength(1);
    expect(section(tab)?.querySelector("li")?.textContent).toContain(
      "Tillagd 20 december 2026Inte använd än",
    );
    expect(document.activeElement).toBe(buttonNamed(section(tab)!, "Lägg till passkey"));
  });

  test("closing the browser's dialog is no error, and the next try starts afresh", async () => {
    const { tab, recorder } = await asAda();
    browser.failure = "NotAllowedError";
    await press(buttonNamed(tab, "Lägg till passkey"));
    expect(alert(tab)).toBeUndefined();
    expect(recorder.calls()).not.toContain("POST /api/account/passkeys");

    browser.failure = undefined;
    await press(buttonNamed(tab, "Lägg till passkey"));

    expect(news(tab)).toBe("Passkeyn är tillagd.");
    expect(
      recorder.calls().filter((call) => call === "POST /api/account/passkeys/options"),
    ).toHaveLength(2);
  });

  test("a device that already has one says so", async () => {
    const { tab } = await asAda();
    browser.failure = "InvalidStateError";

    await press(buttonNamed(tab, "Lägg till passkey"));

    expect(alert(tab)).toBe("Den här enheten har redan en passkey för kontot.");
  });

  test.each([
    ["/api/account/passkeys/options", 409, "Kontot har redan 10 passkeys. Ta bort en först."],
    ["/api/account/passkeys", 410, "Det tog för lång tid. Försök igen."],
    [
      "/api/account/passkeys",
      422,
      "Passkeyn kunde inte läggas till. Den kan redan finnas på ett konto.",
    ],
    [
      "/api/account/passkeys",
      500,
      "Det går inte att lägga till en passkey just nu. Försök igen senare.",
    ],
  ])("%s answered with %p", async (path, status, message) => {
    const { tab, recorder } = await asAda();
    recorder.intercept = (request) =>
      request.path === path ? new Response(null, { status }) : undefined;

    await press(buttonNamed(tab, "Lägg till passkey"));

    expect(alert(tab)).toBe(message);
  });

  test("later, adding one first needs a new login, by code or by passkey", async () => {
    const { tab, server } = await asAda();
    await press(buttonNamed(tab, "Lägg till passkey"));
    server.passTime(11 * MINUTE);

    await press(buttonNamed(tab, "Lägg till passkey"));
    expect(dialog(tab).textContent).toContain("Bekräfta att det är du");
    await press(buttonNamed(dialog(tab), "Använd passkey"));
    // The browser wants a press of its own for the next dialog.
    await press(buttonNamed(dialog(tab), "Lägg till passkey"));
    expect(dialog(tab)).toBeNull();
    expect(section(tab)?.querySelectorAll("li")).toHaveLength(2);
    expect(document.activeElement).toBe(buttonNamed(section(tab)!, "Lägg till passkey"));

    server.passTime(11 * MINUTE);
    await press(buttonNamed(tab, "Lägg till passkey"));
    await submit(dialog(tab), "ada@example.com");
    await submit(dialog(tab), server.mailbox.sent.at(-1)!.code);
    await press(buttonNamed(dialog(tab), "Lägg till passkey"));
    expect(section(tab)?.querySelectorAll("li")).toHaveLength(3);
  });

  test("without one on the account, only the code confirms who is there", async () => {
    const { tab, server } = await asAda();
    server.passTime(11 * MINUTE);

    await press(buttonNamed(tab, "Lägg till passkey"));

    expect(hasButton(dialog(tab), "Använd passkey")).toBe(false);
    await click(dialog(tab).querySelector<HTMLElement>('[aria-label="Stäng"]')!);
    expect(document.activeElement).toBe(buttonNamed(section(tab)!, "Lägg till passkey"));
  });

  test("removing one takes a confirmation, which warns when it is the last", async () => {
    const { tab, server } = await asAda();
    await press(buttonNamed(tab, "Lägg till passkey"));
    await press(buttonNamed(tab, "Lägg till passkey"));

    // Added the same day, they are told apart by the time.
    expect(section(tab)?.querySelector("li")?.textContent).toContain("20 december 2026 kl. 12:00");
    await press(buttonNamed(section(tab)!, "Ta bort"));
    expect(dialog(tab).textContent).not.toContain("enda passkey");
    await press(buttonNamed(dialog(tab), "Avbryt"));
    expect(document.activeElement?.textContent).toBe("Ta bort");
    expect(section(tab)?.querySelectorAll("li")).toHaveLength(2);

    await press(buttonNamed(section(tab)!, "Ta bort"));
    await press(buttonNamed(dialog(tab), "Ta bort passkey"));
    expect(section(tab)?.querySelectorAll("li")).toHaveLength(1);
    expect(news(tab)).toBe("Passkeyn är borttagen.");
    expect(section(tab)?.querySelector("li")?.textContent).not.toContain("kl.");
    expect(document.activeElement?.textContent).toBe("Passkeys");

    await press(buttonNamed(section(tab)!, "Ta bort"));
    expect(dialog(tab).textContent).toContain("Det är kontots enda passkey.");
    await press(buttonNamed(dialog(tab), "Ta bort passkey"));
    expect(section(tab)?.querySelectorAll("li")).toHaveLength(0);
    expect(server.sqlite.query("SELECT COUNT(*) AS n FROM passkeys").get()).toEqual({ n: 0 });
  });

  test("one removed while another's removal is on its way stays gone", async () => {
    const { tab, recorder } = await asAda();
    await press(buttonNamed(tab, "Lägg till passkey"));
    await press(buttonNamed(tab, "Lägg till passkey"));
    const removeButtons = () =>
      [...section(tab)!.querySelectorAll<HTMLElement>("li button")].filter(
        ({ textContent }) => textContent === "Ta bort",
      );
    const sent = Promise.withResolvers<undefined>();
    recorder.intercept = ({ method }) => (method === "DELETE" ? sent.promise : undefined);

    await press(removeButtons()[0]!);
    await press(buttonNamed(dialog(tab), "Ta bort passkey"));
    // As Escape does, also while it is being removed.
    await act(async () => (dialog(tab) as HTMLDialogElement).close());
    recorder.intercept = undefined;
    await press(removeButtons()[1]!);
    await press(buttonNamed(dialog(tab), "Ta bort passkey"));
    expect(section(tab)?.querySelectorAll("li")).toHaveLength(1);
    sent.resolve(undefined);
    await settle();

    expect(section(tab)?.querySelectorAll("li")).toHaveLength(0);
  });

  test("a removal that didn't reach the server says so and keeps it", async () => {
    const { tab, recorder } = await asAda();
    await press(buttonNamed(tab, "Lägg till passkey"));
    recorder.intercept = ({ method }) =>
      method === "DELETE" ? new Response(null, { status: 500 }) : undefined;

    await press(buttonNamed(section(tab)!, "Ta bort"));
    await press(buttonNamed(dialog(tab), "Ta bort passkey"));

    expect(alert(dialog(tab))).toBe("Det gick inte att ta bort passkeyn just nu. Försök igen.");
    expect(section(tab)?.querySelectorAll("li")).toHaveLength(1);
  });

  test("a session that ended shows as signed out", async () => {
    const { tab, server } = await asAda();
    server.sqlite.run("DELETE FROM sessions");

    await press(buttonNamed(tab, "Lägg till passkey"));

    expect(heading(tab)).toBe("Du är utloggad");
  });
});

describe("a browser without passkeys", () => {
  test("shows nothing about them, but lets an account's own be removed", async () => {
    const { tab, open } = await asAda();
    await press(buttonNamed(tab, "Lägg till passkey"));
    closeTabs();
    Reflect.deleteProperty(globalThis, "PublicKeyCredential");

    const again = await open();
    await openSettings(again);
    expect(hasButton(again, "Lägg till passkey")).toBe(false);
    await press(buttonNamed(section(again)!, "Ta bort"));
    await press(buttonNamed(dialog(again), "Ta bort passkey"));
    closeTabs();

    expect(section(await open())).toBeNull();
    closeTabs();
    const { tab: login } = await signedOut(api());
    expect(hasButton(login, "Logga in med passkey")).toBe(false);
  });
});

describe("logging in with a passkey", () => {
  async function adaWithPasskey() {
    const { tab, server } = await asAda();
    await press(buttonNamed(tab, "Lägg till passkey"));
    closeTabs();
    return server;
  }

  test("signs the device in", async () => {
    const { tab } = await signedOut(await adaWithPasskey());

    await press(buttonNamed(tab, "Logga in med passkey"));

    expect(heading(tab)).toBe("Konto");
    expect(signedInName(tab)).toBe("Ada");
    expect(section(tab)?.textContent).toContain("Senast använd i dag");
  });

  test("closing the browser's dialog is no error", async () => {
    const { tab, recorder } = await signedOut(await adaWithPasskey());
    browser.failure = "NotAllowedError";

    await press(buttonNamed(tab, "Logga in med passkey"));

    expect(alert(tab)).toBeUndefined();
    expect(recorder.calls()).not.toContain("POST /api/passkeys/login");
    expect(document.activeElement?.textContent).toBe("Logga in med passkey");
  });

  test("one the account no longer has says so, and a new try gets new options", async () => {
    const server = await adaWithPasskey();
    server.sqlite.run("UPDATE passkeys SET credential_id = 'another'");
    const { tab, recorder } = await signedOut(server);

    await press(buttonNamed(tab, "Logga in med passkey"));
    await press(buttonNamed(tab, "Logga in med passkey"));

    expect(alert(tab)).toBe(
      "Det går inte att logga in med den passkeyn. Den kan vara borttagen från kontot. Använd en kod i stället.",
    );
    expect(
      recorder.calls().filter((call) => call === "POST /api/passkeys/login/options"),
    ).toHaveLength(2);
  });

  test("while nobody at all has a passkey, points to the emailed code", async () => {
    const server = await adaWithPasskey();
    server.sqlite.run("DELETE FROM passkeys");
    const { tab } = await signedOut(server);

    await press(buttonNamed(tab, "Logga in med passkey"));

    // Only the one that added it.
    expect(browser.dialogs).toBe(1);
    expect(alert(tab)).toBe(
      "Det går inte att logga in med passkey just nu. Använd en kod i stället.",
    );
  });

  test("left for the emailed code meanwhile, it doesn't sign anyone in", async () => {
    const { tab, recorder } = await signedOut(await adaWithPasskey());
    let giveOptions = () => {};
    recorder.intercept = ({ path }) =>
      path === "/api/passkeys/login/options"
        ? new Promise((resolve) => (giveOptions = () => resolve(undefined)))
        : undefined;
    await press(buttonNamed(tab, "Logga in med passkey"));
    await submit(tab, "bo@example.com");

    giveOptions();
    await settle();

    expect(browser.dialogs).toBe(1);
    expect(heading(tab)).toBe("Skriv in koden");
  });
});

describe("the name passkeys are listed by", () => {
  const names = () => browser.toldNames.map(({ name }) => name);

  async function rename(tab: HTMLElement, username: string) {
    await click(buttonNamed(tab, "Ändra användarnamn"));
    await submit(tab.querySelector<HTMLElement>('[aria-labelledby="account-username"]')!, username);
    await settle();
  }

  test("follows a changed username, for the user the passkey was made for", async () => {
    const { tab, server } = await asAda();
    await press(buttonNamed(tab, "Lägg till passkey"));

    await rename(tab, "Åda Öst");

    expect(names().at(-1)).toBe("Åda Öst");
    const { id } = server.sqlite.query("SELECT id FROM accounts").get() as { id: string };
    expect(browser.toldNames.at(-1)!.userId).toBe(Buffer.from(id).toString("base64url"));
  });

  test("catches up at the next login after a change on another device", async () => {
    const { tab, server } = await asAda();
    await press(buttonNamed(tab, "Lägg till passkey"));
    closeTabs();
    server.sqlite.run("UPDATE players SET nickname = 'Ada Lind'");
    const { tab: other } = await signedOut(server);

    await press(buttonNamed(other, "Logga in med passkey"));

    expect(names().at(-1)).toBe("Ada Lind");
  });

  test("catches up when a device still signed in opens the account", async () => {
    const { tab, server, open } = await asAda();
    await press(buttonNamed(tab, "Lägg till passkey"));
    closeTabs();
    server.sqlite.run("UPDATE players SET nickname = 'Ada Lind'");
    browser.toldNames = [];

    await open();

    expect(names()).not.toContain("Ada");
    expect(names()).toContain("Ada Lind");
  });

  test("isn't told for an account without passkeys", async () => {
    const { tab } = await asAda();

    await rename(tab, "Ada Lind");

    expect(names()).toEqual([]);
  });

  test("is left as it was by a browser that can't be told, or refuses", async () => {
    const { tab } = await asAda();
    await press(buttonNamed(tab, "Lägg till passkey"));
    const passkeyApi = (globalThis as unknown as { PublicKeyCredential: object })
      .PublicKeyCredential;
    const warn = spyOn(console, "warn").mockImplementation(() => {});
    Object.assign(passkeyApi, {
      signalCurrentUserDetails: () => Promise.reject(new DOMException("No", "SecurityError")),
    });
    await rename(tab, "Ada Lind");
    expect(signedInName(tab)).toBe("Ada Lind");
    expect(warn).toHaveBeenCalledTimes(1);
    warn.mockRestore();

    Reflect.deleteProperty(passkeyApi, "signalCurrentUserDetails");
    await rename(tab, "Ada Berg");
    expect(signedInName(tab)).toBe("Ada Berg");
  });
});

describe("the login screen", () => {
  const ways = (tab: HTMLElement) =>
    [...tab.querySelectorAll<HTMLElement>(".account-ways-on button")].map((button) => [
      button.textContent,
      button.classList.contains("account-primary"),
    ]);

  test("puts the passkey first, and email after it", async () => {
    const { tab } = await signedOut(api());

    expect(ways(tab)).toEqual([
      ["Logga in med passkey", true],
      ["Fortsätt med mejl", false],
    ]);
  });

  test("has email as the main way on in a browser without passkeys", async () => {
    Reflect.deleteProperty(globalThis, "PublicKeyCredential");
    const { tab } = await signedOut(api());

    expect(ways(tab)).toEqual([["Fortsätt med mejl", true]]);
    expect(tab.querySelector(".account-or")).toBeNull();
  });
});

describe("the offer of a passkey after a login by email", () => {
  const OFFER = "Logga in snabbare nästa gång";

  async function newAccount(server = api()) {
    const { tab, recorder } = await signedOut(server);
    await submit(tab, "ada@example.com");
    await submit(tab, server.mailbox.sent.at(-1)!.code);
    await submit(tab, "Ada");
    return { tab, recorder, server };
  }

  async function logInByCode(server: ReturnType<typeof api>) {
    const { tab } = await signedOut(server);
    await submit(tab, "ada@example.com");
    await submit(tab, server.mailbox.sent.at(-1)!.code);
    return tab;
  }

  test("a new account can add one at once, and isn't offered another", async () => {
    const { tab, server } = await newAccount();
    expect(heading(tab)).toBe(OFFER);
    expect(document.activeElement?.textContent).toBe(OFFER);

    await press(buttonNamed(tab, "Lägg till passkey"));

    expect(heading(tab)).toBe("Konto");
    expect(tab.querySelector(".account-notice")?.textContent).toBe("Passkeyn är tillagd.");
    expect(section(tab)?.querySelectorAll("li")).toHaveLength(1);
    closeTabs();
    expect(heading(await logInByCode(server))).toBe("Konto");
  });

  test("Inte nu goes on to the account, and the next login by email offers it again", async () => {
    const { tab, server } = await newAccount();

    await click(buttonNamed(tab, "Inte nu"));

    expect(heading(tab)).toBe("Konto");
    expect(signedInName(tab)).toBe("Ada");
    expect(browser.dialogs).toBe(0);
    closeTabs();
    expect(heading(await logInByCode(server))).toBe(OFFER);
  });

  test("closing the browser's dialog leaves the offer standing", async () => {
    const { tab } = await newAccount();
    browser.failure = "NotAllowedError";

    await press(buttonNamed(tab, "Lägg till passkey"));

    expect(heading(tab)).toBe(OFFER);
    expect(alert(tab)).toBeUndefined();
  });

  test("a failure says so, and can be tried again", async () => {
    const { tab, recorder } = await newAccount();
    recorder.intercept = ({ path }) =>
      path === "/api/account/passkeys" ? new Response(null, { status: 500 }) : undefined;
    await press(buttonNamed(tab, "Lägg till passkey"));
    expect(alert(tab)).toBe("Det går inte att lägga till en passkey just nu. Försök igen senare.");

    recorder.intercept = undefined;
    await press(buttonNamed(tab, "Lägg till passkey"));

    expect(heading(tab)).toBe("Konto");
  });

  test("answered long after the login, it points to the account page", async () => {
    const { tab, server } = await newAccount();
    server.passTime(11 * MINUTE);

    await press(buttonNamed(tab, "Lägg till passkey"));

    expect(heading(tab)).toBe("Konto");
    expect(tab.querySelector(".account-notice")?.textContent).toContain(
      "Du kan lägga till en passkey under Inställningar i stället.",
    );
    expect(hasButton(section(tab)!, "Lägg till passkey")).toBe(true);
  });

  test("a session that ended meanwhile shows as signed out", async () => {
    const { tab, server } = await newAccount();
    server.sqlite.run("DELETE FROM sessions");

    await press(buttonNamed(tab, "Lägg till passkey"));

    expect(heading(tab)).toBe("Du är utloggad");
  });

  test("isn't made in a browser without passkeys", async () => {
    Reflect.deleteProperty(globalThis, "PublicKeyCredential");

    expect(heading((await newAccount()).tab)).toBe("Konto");
  });
});

test("changing the email address can be confirmed with the account's passkey", async () => {
  const { tab, server } = await signedInAs("Ada");
  await press(buttonNamed(tab, "Lägg till passkey"));

  await press(buttonNamed(tab, "Ändra mejladress"));
  expect(dialog(tab).textContent).not.toContain("Du behöver komma åt");
  await press(buttonNamed(dialog(tab), "Använd passkey"));
  await submit(dialog(tab), "ny@example.com");
  await submit(dialog(tab), server.mailbox.sent.at(-1)!.code);

  expect(dialog(tab)).toBeNull();
  // The old address, which the player may have lost, was never needed.
  expect(server.mailbox.sent.map(({ to }) => to)).toEqual(["ny@example.com"]);
});

test("deleting the account can be confirmed with its passkey, not with another account's", async () => {
  const { tab: bos, server } = await signedInAs("Bo");
  await press(buttonNamed(bos, "Lägg till passkey"));
  closeTabs();
  const { tab } = await signedInAs("Ada", server);
  await press(buttonNamed(tab, "Lägg till passkey"));
  server.passTime(11 * MINUTE);
  await press(buttonNamed(tab, "Radera kontot"));
  await press(buttonNamed(dialog(tab), "Radera kontot"));
  const [bosPasskey, adasPasskey] = browser.passkeys;

  browser.passkeys = [bosPasskey!];
  await press(buttonNamed(dialog(tab), "Använd passkey"));
  expect(alert(dialog(tab))).toBe(
    "Den passkeyn hör till ett annat konto. Välj en annan, eller använd en kod.",
  );
  browser.passkeys = [adasPasskey!];
  await press(buttonNamed(dialog(tab), "Använd passkey"));
  expect(heading(tab)).toBe("Logga in eller skapa konto");
  expect(server.sqlite.query("SELECT username_key FROM accounts").all()).toEqual([
    { username_key: "bo" },
  ]);
});
