import { describe, expect, test } from "bun:test";
import { act } from "react";
import { acceptInvite, askToBeFriends, createInvite } from "./accounts/accountClient";
import { memoryStorage } from "./progress/storage";
import { api, type SignedInDevice, TEST_SITE } from "./server/testApi";
import { buttonNamed, recordingFetch, setUpAppPage } from "./testSupport/appPage";

const { dom, openTab, closeTabs, click, settle } = await setUpAppPage();

type Server = ReturnType<typeof api>;

const section = (tab: HTMLElement) =>
  tab.querySelector<HTMLElement>('[aria-labelledby="account-friends"]')!;
const invitation = (tab: HTMLElement) => tab.querySelector<HTMLElement>(".account-invite");
const dialog = (tab: HTMLElement) => tab.querySelector<HTMLElement>("dialog")!;
const alert = (within: HTMLElement) => within.querySelector('[role="alert"]')?.textContent;
const news = (tab: HTMLElement) =>
  [...section(tab).querySelectorAll('[role="status"]')].map((each) => each.textContent).join("");
const notice = (tab: HTMLElement) => tab.querySelector(".account-notice")?.textContent;
const heading = (tab: HTMLElement) => tab.querySelector(".account-page h2")?.textContent;
/** The names in one of the section's lists; none when it isn't there. */
const names = (tab: HTMLElement, list: string) =>
  [...section(tab).querySelectorAll(`ul[aria-label="${list}"] li > p`)].map(
    (name) => name.textContent,
  );
const hasButton = (within: HTMLElement, name: string) =>
  [...within.querySelectorAll("button")].some((button) => button.textContent === name);

async function submit(within: HTMLElement, value: string) {
  const setValue = Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, "value");
  const input = within.querySelector<HTMLInputElement>(".account-field input")!;
  await act(async () => {
    setValue?.set?.call(input, value);
    input.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
  });
  await click(input.form!.querySelector<HTMLElement>('button[type="submit"]')!);
  await settle();
}

/** Presses a button that has the focus, as a player does. */
async function press(button: HTMLElement) {
  button.focus();
  await click(button);
  await settle();
}

const fetchAs = (server: Server, { cookie }: SignedInDevice) =>
  recordingFetch(server, { cookie }).fetch;

/** `from` asks `to`, elsewhere. */
async function ask(server: Server, from: string, to: string) {
  const device = await server.signIn(from);
  await askToBeFriends(fetchAs(server, device), device.id, to);
}

async function inviteFrom(server: Server, username: string) {
  const device = await server.signIn(username);
  const reply = await createInvite(fetchAs(server, device), device.id);
  if (reply.kind !== "ok") throw new Error(reply.kind);
  return reply.value.token;
}

const friendships = (server: Server) =>
  server.sqlite.query<{ n: number }, []>("SELECT COUNT(*) / 2 AS n FROM friendships").get()!.n;

/** /konto as an account's own device sees it. */
async function openAs(server: Server, username: string, props: Parameters<typeof openTab>[2] = {}) {
  const account = await server.signIn(username);
  const storage = memoryStorage();
  storage.setItem(
    "akle:account",
    JSON.stringify({ id: account.id, username, historyRevision: null }),
  );
  const recorder = recordingFetch(server, { cookie: account.cookie });
  const tab = await openTab(storage, recorder.fetch, {
    path: "/konto",
    accountsOpen: true,
    ...props,
  });
  return { tab, recorder, account };
}

describe("asking by username", () => {
  test("a request waits for an answer, and can be taken back", async () => {
    const server = api();
    await server.signIn("Bo");
    const { tab } = await openAs(server, "Ada");

    await submit(section(tab), "bo");
    expect(news(tab)).toBe("Förfrågan till bo är skickad.");
    expect(names(tab, "Skickade vänförfrågningar")).toEqual(["Bo"]);
    expect(section(tab).querySelector<HTMLInputElement>(".account-field input")?.value).toBe("");
    expect(friendships(server)).toBe(0);

    await press(buttonNamed(section(tab), "Ta bort förfrågan till Bo"));
    expect(names(tab, "Skickade vänförfrågningar")).toEqual(["Bo"]);
    await press(buttonNamed(dialog(tab), "Ta bort"));
    expect(names(tab, "Skickade vänförfrågningar")).toEqual([]);
    expect(news(tab)).toBe("Förfrågan till Bo är borttagen.");
    expect(document.activeElement?.textContent).toBe("Vänner");
  });

  test("asking someone who already asked makes friends", async () => {
    const server = api();
    await server.signIn("Ada");
    await ask(server, "Bo", "Ada");
    const { tab } = await openAs(server, "Ada");

    await submit(section(tab), "Bo");

    expect(news(tab)).toBe("Du och Bo är vänner.");
    expect(names(tab, "Dina vänner")).toEqual(["Bo"]);
  });

  test.each([
    ["Ada", "Det är ditt eget användarnamn."],
    ["Okänd", "Det finns inget konto med det användarnamnet. Kontrollera stavningen."],
    ["x", "Användarnamnet behöver minst 2 tecken."],
  ])("%p is refused in the field", async (name, message) => {
    const { tab } = await openAs(api(), "Ada");

    await submit(section(tab), name);

    expect(alert(section(tab))).toBe(message);
    expect(document.activeElement).toBe(section(tab).querySelector(".account-field input"));
  });

  test("someone who takes no requests is said to, and the name stays to be changed", async () => {
    const server = api();
    await server.signIn("Bo");
    server.sqlite.run("UPDATE accounts SET accepts_friend_requests = 0");
    const { tab } = await openAs(server, "Ada");

    await submit(section(tab), "Bo");

    expect(alert(section(tab))).toBe("Bo tar inte emot vänförfrågningar.");
    expect(names(tab, "Skickade vänförfrågningar")).toEqual([]);
    const field = section(tab).querySelector<HTMLInputElement>(".account-field input");
    expect(field?.value).toBe("Bo");
    expect(document.activeElement).toBe(field);
  });

  test("a reached limit says which there are", async () => {
    const server = api();
    await server.signIn("Bo");
    const { tab, recorder } = await openAs(server, "Ada");
    recorder.intercept = ({ method }) =>
      method === "POST" ? new Response(null, { status: 409 }) : undefined;

    await submit(section(tab), "Bo");

    expect(alert(section(tab))).toBe(
      "Det går inte att skicka fler. Du kan ha högst 100 vänner och 20 förfrågningar som väntar på svar.",
    );
  });
});

describe("answering a request", () => {
  test("nobody is a friend before Bli vänner is pressed", async () => {
    const server = api();
    await server.signIn("Ada");
    await ask(server, "Bo", "Ada");
    const { tab } = await openAs(server, "Ada");
    expect(names(tab, "Vänförfrågningar")).toEqual(["Bo"]);
    expect(friendships(server)).toBe(0);
    const friendsTab = tab.querySelector('.account-tabs a[href="/konto/vanner"]');
    expect(friendsTab?.textContent).toBe("Vänner (1)");

    await press(buttonNamed(section(tab), "Bli vänner"));

    expect(friendsTab?.textContent).toBe("Vänner");
    expect(friendships(server)).toBe(1);
    expect(news(tab)).toBe("Du och Bo är vänner.");
    expect(names(tab, "Vänförfrågningar")).toEqual([]);
    expect(names(tab, "Dina vänner")).toEqual(["Bo"]);
    expect(document.activeElement?.textContent).toBe("Vänner");
  });

  test("declining is confirmed, closes the own link, and isn't told to the sender", async () => {
    const server = api();
    await inviteFrom(server, "Ada");
    await ask(server, "Bo", "Ada");
    const { tab } = await openAs(server, "Ada");
    expect(hasButton(section(tab), "Stäng länken")).toBe(true);

    await press(buttonNamed(section(tab), "Neka"));
    expect(dialog(tab).textContent).toContain("Bo får inte veta att du har sagt nej");
    expect(dialog(tab).textContent).toContain("Din vänlänk stängs");
    expect(names(tab, "Vänförfrågningar")).toEqual(["Bo"]);
    await press(buttonNamed(dialog(tab), "Neka"));

    expect(names(tab, "Vänförfrågningar")).toEqual([]);
    expect(hasButton(section(tab), "Skapa vänlänk")).toBe(true);
    closeTabs();
    const { tab: bos } = await openAs(server, "Bo");
    expect(names(bos, "Skickade vänförfrågningar")).toEqual(["Ada"]);
    expect(section(bos).textContent).not.toMatch(/nek|sagt nej/i);
  });

  test("one taken back meanwhile says so and goes away", async () => {
    const server = api();
    await server.signIn("Ada");
    await ask(server, "Bo", "Ada");
    const { tab } = await openAs(server, "Ada");
    server.sqlite.run("DELETE FROM friend_requests");

    await press(buttonNamed(section(tab), "Bli vänner"));

    expect(alert(section(tab))).toBe("Förfrågan från Bo finns inte längre.");
    expect(names(tab, "Vänförfrågningar")).toEqual([]);
    expect(friendships(server)).toBe(0);
  });

  test("at the limit it stays", async () => {
    const server = api();
    await server.signIn("Ada");
    await ask(server, "Bo", "Ada");
    const { tab, recorder } = await openAs(server, "Ada");
    recorder.intercept = ({ method }) =>
      method === "PUT" ? new Response(null, { status: 409 }) : undefined;

    await press(buttonNamed(section(tab), "Bli vänner"));

    expect(alert(section(tab))).toBe("Det går inte, för en av er har redan 100 vänner.");
    expect(names(tab, "Vänförfrågningar")).toEqual(["Bo"]);
  });
});

describe("the list of friends", () => {
  test("is sorted by name, and removing one is confirmed", async () => {
    const server = api();
    const token = await inviteFrom(server, "Ada");
    for (const name of ["Östen", "Åsa", "bo", "Zoe"]) {
      const friend = await server.signIn(name);
      await acceptInvite(fetchAs(server, friend), friend.id, token);
    }
    const { tab } = await openAs(server, "Ada");
    expect(names(tab, "Dina vänner")).toEqual(["bo", "Zoe", "Åsa", "Östen"]);

    await press(buttonNamed(section(tab), "Ta bort"));
    expect(dialog(tab).textContent).toContain(
      "och ser inte det som bara är för vänner på varandras profiler. bo får inget meddelande.",
    );
    expect(friendships(server)).toBe(4);
    await press(buttonNamed(dialog(tab), "Avbryt"));
    expect(document.activeElement?.getAttribute("aria-label")).toBe("Ta bort bo");
    await press(buttonNamed(section(tab), "Ta bort"));
    await press(buttonNamed(dialog(tab), "Ta bort vän"));

    expect(names(tab, "Dina vänner")).toEqual(["Zoe", "Åsa", "Östen"]);
    expect(news(tab)).toBe("bo är inte längre din vän.");
    expect(hasButton(section(tab), "Skapa vänlänk")).toBe(true);
    expect(document.activeElement?.textContent).toBe("Vänner");
  });

  test("leads to their profiles, unlike the requests", async () => {
    const server = api();
    const token = await inviteFrom(server, "Ada");
    const friend = await server.signIn("Åsa & Bo");
    await acceptInvite(fetchAs(server, friend), friend.id, token);
    await ask(server, "Disa", "Ada");
    await server.signIn("Egil");
    await ask(server, "Ada", "Egil");
    const { tab } = await openAs(server, "Ada");
    expect(names(tab, "Vänförfrågningar")).toEqual(["Disa"]);
    expect(names(tab, "Skickade vänförfrågningar")).toEqual(["Egil"]);

    const links = [...section(tab).querySelectorAll(".account-list a")];
    expect(links.map((link) => [link.textContent, link.getAttribute("href")])).toEqual([
      ["Åsa & Bo", "/profil?namn=%C3%85sa%20%26%20Bo"],
    ]);
  });

  test("that can't be loaded can be tried again", async () => {
    const server = api();
    let down = true;
    const recorder = recordingFetch(server, { cookie: (await server.signIn("Ada")).cookie });
    recorder.intercept = ({ path }) =>
      down && path === "/api/friends" ? new Response(null, { status: 500 }) : undefined;
    const tab = await openTab(memoryStorage(), recorder.fetch, {
      path: "/konto",
      accountsOpen: true,
    });
    expect(section(tab).textContent).toContain("Vännerna kan inte visas just nu.");

    down = false;
    await press(buttonNamed(section(tab), "Försök igen"));

    expect(section(tab).textContent).toContain("Du har inga vänner här än.");
    expect(document.activeElement?.textContent).toBe("Vänner");
  });
});

describe("the own invite link", () => {
  test("is made, shown again and closed", async () => {
    const server = api();
    const { tab } = await openAs(server, "Ada");

    await press(buttonNamed(section(tab), "Skapa vänlänk"));
    expect(section(tab).textContent).toContain("Den gäller till 27 december 2026 kl. 12:00.");
    expect(hasButton(section(tab), "Kopiera länk")).toBe(true);
    expect(document.activeElement?.textContent).toBe("Vänlänk");

    await press(buttonNamed(section(tab), "Stäng länken"));
    expect(hasButton(section(tab), "Skapa vänlänk")).toBe(true);
    expect(news(tab)).toBe("Länken är stängd.");
    expect(server.sqlite.query("SELECT COUNT(*) AS n FROM friend_invites").get()).toEqual({ n: 0 });
  });
});

describe("someone else's invite link", () => {
  const at = (token: string) => ({ search: `?van=${token}` });

  test("signed in, it asks, and makes friends only once accepted", async () => {
    const server = api();
    const token = await inviteFrom(server, "Bo");
    dom.window.history.replaceState(null, "", `/konto?van=${token}`);
    const { tab, recorder } = await openAs(server, "Ada", at(token));

    expect(invitation(tab)?.textContent).toContain("Bo vill bli vän med dig på Åkle.");
    expect(invitation(tab)?.textContent).toContain(
      "Som vänner ser ni varandra under Vänner på topplistorna, och det ni visar för vänner på era profiler.",
    );
    expect(dom.window.location.href).toBe(`${TEST_SITE}/konto`);
    expect(friendships(server)).toBe(0);
    expect(recorder.calls()).not.toContain(`POST /api/invites/${token}/accept`);

    await press(buttonNamed(invitation(tab)!, "Bli vänner"));

    expect(friendships(server)).toBe(1);
    expect(notice(tab)).toBe("Du och Bo är vänner.");
    expect(invitation(tab)).toBeNull();
    expect(names(tab, "Dina vänner")).toEqual(["Bo"]);
    expect(document.activeElement?.textContent).toBe("Konto");
  });

  test("accepted slowly, it keeps what was changed on the account meanwhile", async () => {
    const server = api();
    const token = await inviteFrom(server, "Bo");
    const { tab, recorder } = await openAs(server, "Ada", at(token));
    const statistics = () =>
      tab.querySelector<HTMLElement>('[aria-label="Vem ser din statistik?"]')!;
    const sent = Promise.withResolvers<undefined>();
    recorder.intercept = ({ path }) => (path.endsWith("/accept") ? sent.promise : undefined);

    await press(buttonNamed(invitation(tab)!, "Bli vänner"));
    await press(buttonNamed(statistics(), "Alla"));
    sent.resolve(undefined);
    await settle();
    await settle();

    expect(notice(tab)).toBe("Du och Bo är vänner.");
    expect(names(tab, "Dina vänner")).toEqual(["Bo"]);
    expect(statistics().querySelector('[aria-pressed="true"]')?.textContent).toBe("Alla");
  });

  test("Inte nu puts it away for good, without an answer", async () => {
    const server = api();
    const token = await inviteFrom(server, "Bo");
    const sessionStorage = memoryStorage();
    const { tab } = await openAs(server, "Ada", { ...at(token), sessionStorage });

    await press(buttonNamed(invitation(tab)!, "Inte nu"));
    expect(invitation(tab)).toBeNull();
    closeTabs();

    const { tab: later } = await openAs(server, "Ada", { sessionStorage });
    expect(invitation(later)).toBeNull();
    expect(friendships(server)).toBe(0);
  });

  test("survives signing up, reloads included, and still asks", async () => {
    const server = api();
    const token = await inviteFrom(server, "Bo");
    const sessionStorage = memoryStorage();
    const storage = memoryStorage();
    const recorder = recordingFetch(server);
    const open = (search = "") =>
      openTab(storage, recorder.fetch, {
        path: "/konto",
        accountsOpen: true,
        sessionStorage,
        search,
      });
    const first = await open(`?van=${token}`);
    expect(invitation(first)?.textContent).toContain("Bo vill bli vän med dig på Åkle.");
    expect(invitation(first)?.querySelector("button")).toBeNull();
    await submit(first, "ada@example.com");
    closeTabs();

    const second = await open();
    await submit(second, server.mailbox.sent.at(-1)!.code);
    await submit(second, "Ada");
    expect(heading(second)).toBe("Konto");
    expect(invitation(second)?.textContent).toContain("Bo vill bli vän med dig på Åkle.");
    expect(friendships(server)).toBe(0);

    await press(buttonNamed(invitation(second)!, "Bli vänner"));
    expect(friendships(server)).toBe(1);
  });

  test("one's own says so and offers nothing to accept", async () => {
    const server = api();
    const token = await inviteFrom(server, "Ada");
    const { tab } = await openAs(server, "Ada", at(token));

    expect(invitation(tab)?.textContent).toContain("Det här är din egen vänlänk.");
    expect(hasButton(invitation(tab)!, "Bli vänner")).toBe(false);
  });

  test.each(["A".repeat(22), "inte-en-länk"])("%p is no open link", async (token) => {
    const { tab } = await openAs(api(), "Ada", at(token));

    expect(invitation(tab)?.textContent).toContain("Vänlänken gäller inte längre.");
    await press(buttonNamed(invitation(tab)!, "Stäng"));
    expect(invitation(tab)).toBeNull();
  });

  test("closed, or at the limit, once accepted, it says so", async () => {
    const server = api();
    const token = await inviteFrom(server, "Bo");
    const { tab, recorder } = await openAs(server, "Ada", at(token));
    recorder.intercept = ({ method }) =>
      method === "POST" ? new Response(null, { status: 409 }) : undefined;
    await press(buttonNamed(invitation(tab)!, "Bli vänner"));
    expect(alert(invitation(tab)!)).toBe("Det går inte, för en av er har redan 100 vänner.");

    recorder.intercept = undefined;
    server.sqlite.run("DELETE FROM friend_invites");
    await press(buttonNamed(invitation(tab)!, "Bli vänner"));
    expect(invitation(tab)?.textContent).toContain("Vänlänken gäller inte längre.");
    // The button pressed is gone, but not the player's place on the page.
    expect(document.activeElement).toBe(invitation(tab));
  });
});

describe("the header's icon", () => {
  const icon = (tab: HTMLElement) => tab.querySelector<HTMLElement>(".account-open")!;

  test("has a dot and says how many requests wait, until they are answered", async () => {
    const server = api();
    await server.signIn("Ada");
    await ask(server, "Bo", "Ada");
    await ask(server, "Ceta", "Ada");
    const { tab } = await openAs(server, "Ada");
    expect(icon(tab).getAttribute("aria-label")).toBe("Konto, 2 vänförfrågningar");
    expect(icon(tab).querySelector(".account-dot")).not.toBeNull();

    await press(buttonNamed(section(tab), "Bli vänner"));
    expect(icon(tab).getAttribute("aria-label")).toBe("Konto, 1 vänförfrågan");

    await press(buttonNamed(section(tab), "Neka"));
    await press(buttonNamed(dialog(tab), "Neka"));
    expect(icon(tab).getAttribute("aria-label")).toBe("Konto");
    expect(icon(tab).querySelector(".account-dot")).toBeNull();
  });
});
