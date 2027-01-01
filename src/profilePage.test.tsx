import { describe, expect, test } from "bun:test";
import { act } from "react";
import {
  askToBeFriends,
  createInvite,
  dropFriendRequest,
  loadFriends,
} from "./accounts/accountClient";
import type { ProfileVisibility, Visibility } from "./api/accountContract";
import { memoryStorage } from "./progress/storage";
import { api, PLAYER_ID, type SignedInDevice, TEST_SITE } from "./server/testApi";
import { buttonNamed, recordingFetch, setUpAppPage } from "./testSupport/appPage";

const { dom, openTab, click, settle, tellOtherTabs } = await setUpAppPage();
// Loaded beforehand, as the first load can take longer than the tests wait.
await import("./ui/profil/ProfilePage");

type Server = ReturnType<typeof api>;

/** Five wins, the last yesterday, and a loss with a hint before them. Today's trip is #56. */
const HISTORY = [50, 51, 52, 53, 54, 55].map((trip) =>
  trip === 50
    ? { trip, emojiLine: "✅✅✅🟥🟥🟥🟥🟥🟥", hints: 1 }
    : { trip, emojiLine: trip === 55 ? "🟥✅✅✅✅" : "✅✅✅✅", hints: 0 },
);

const page = (tab: HTMLElement) => tab.querySelector<HTMLElement>(".profile-page")!;
const heading = (tab: HTMLElement) => page(tab).querySelector("h2")?.textContent;
const items = (tab: HTMLElement) =>
  [...page(tab).querySelectorAll("h3")].map((each) => each.textContent);
const group = (tab: HTMLElement, name: string) =>
  [...page(tab).querySelectorAll<HTMLElement>(".account-group")].find(
    (each) => each.querySelector("h3")?.textContent === name,
  )!;
const buttons = (tab: HTMLElement) =>
  [...page(tab).querySelectorAll("button")].map((each) => each.textContent);
const links = (tab: HTMLElement) =>
  [...page(tab).querySelectorAll("a")].map((each) => [each.textContent, each.getAttribute("href")]);
const notice = (tab: HTMLElement) =>
  page(tab).querySelector('.account-notice[role="status"]')?.textContent;
const alert = (tab: HTMLElement) => page(tab).querySelector('[role="alert"]')?.textContent;
const text = (tab: HTMLElement) => page(tab).textContent;

/** Presses a button that has the focus, as a player does. */
async function press(button: HTMLElement) {
  button.focus();
  await click(button);
}

const show = (server: Server, { id }: SignedInDevice, chosen: Partial<ProfileVisibility>) => {
  for (const [item, visibility] of Object.entries(chosen)) {
    const column = item === "recentTrips" ? "recent_trips" : item;
    server.sqlite.run(`UPDATE profile_visibility SET ${column} = ?1 WHERE account_id = ?2`, [
      visibility,
      id,
    ]);
  }
};
const everyItem = (visibility: Visibility): ProfileVisibility => ({
  statistics: visibility,
  recentTrips: visibility,
});
const forgetAnswer = ({ sqlite }: Server, { id }: SignedInDevice) =>
  sqlite.run("DELETE FROM profile_visibility WHERE account_id = ?1", [id]);

/** Ada, with trips on her account. */
async function ada(server: Server) {
  const account = await server.signIn("Ada");
  const body = JSON.stringify({ revision: null, entries: HISTORY });
  await server.post("/api/account/sync", body, {
    ...account.gameHeaders,
    ...account.accountHeaders,
  });
  return account;
}

async function ask(server: Server, from: SignedInDevice, to: SignedInDevice) {
  const { fetch } = recordingFetch(server, { cookie: from.cookie });
  await askToBeFriends(fetch, from.id, to.username);
}

/** A profile as the account's own device sees it, or one without an account. */
async function open(
  server: Server,
  viewer: SignedInDevice | undefined,
  search = "?namn=Ada",
  props: Parameters<typeof openTab>[2] = {},
  intercept?: ReturnType<typeof recordingFetch>["intercept"],
) {
  const storage = memoryStorage();
  if (viewer) {
    const { id, username } = viewer;
    storage.setItem("akle:account", JSON.stringify({ id, username, historyRevision: null }));
  }
  const recorder = recordingFetch(server, { cookie: viewer?.cookie });
  recorder.intercept = intercept;
  const tab = await openTab(storage, recorder.fetch, {
    path: "/profil",
    search,
    accountsOpen: true,
    ...props,
  });
  const profileCalls = () => recorder.requests.filter(({ path }) => path.includes("/profiles/"));
  return { tab, storage, recorder, profileCalls };
}

const ALL = ["Statistik", "Senaste dagliga resor"];

describe("what each viewer sees", () => {
  test("a friend sees what is for friends", async () => {
    const server = api();
    const holder = await ada(server);
    const bo = await server.signIn("Bo");
    await ask(server, holder, bo);
    await ask(server, bo, holder);

    const { tab } = await open(server, bo, "?namn=ada");

    expect(heading(tab)).toBe("Ada");
    expect(document.title).toBe("Åkle – Ada");
    expect(items(tab)).toEqual(ALL);
    expect(buttons(tab)).toEqual(["✓Vänner"]);
    const figures = [...group(tab, "Statistik").querySelectorAll("dl > div")].map(
      (each) => each.textContent,
    );
    expect(figures).toEqual([
      "Spelade6",
      "Vinst %83",
      "Nuvarande svit5",
      "Längsta svit5",
      "Perfekt %67",
      "Utan ledtråd %83",
      "Ledtrådar1",
      "Senaste 1083",
    ]);
    expect(
      [...group(tab, "Senaste dagliga resor").querySelectorAll("li")].map(
        (each) => each.textContent,
      ),
    ).toEqual([
      "Resa #55+1",
      "Resa #54Perfekt",
      "Resa #53Perfekt",
      "Resa #52Perfekt",
      "Resa #51Perfekt",
      "Resa #501 ifrån 💡med ledtrådar",
    ]);
    // Whom each is shown to is for the holder only.
    expect(text(tab)).not.toContain("Syns");
  });

  test.each(["not asked", "nobody", "friends"] as const)(
    "a stranger learns nothing of why there is nothing: %s",
    async (reason) => {
      const server = api();
      const holder = await ada(server);
      if (reason === "not asked") forgetAnswer(server, holder);
      else show(server, holder, everyItem(reason));

      const { tab } = await open(server, await server.signIn("Bo"));

      expect(text(tab)).toBe("AdaSkicka vänförfråganDen här profilen är privat.");
    },
  );

  test("anyone sees what is for anyone, without an account, and nothing says there is more", async () => {
    const server = api();
    show(server, await ada(server), { recentTrips: "anyone" });

    const { tab } = await open(server, undefined);

    expect(items(tab)).toEqual(["Senaste dagliga resor"]);
    expect(text(tab)).toBe(
      "AdaLogga in för att skicka en vänförfrågan.Senaste dagliga resorResa #55+1Resa #54PerfektResa #53PerfektResa #52PerfektResa #51PerfektResa #501 ifrån 💡med ledtrådar",
    );
    expect(links(tab)).toEqual([["Logga in", "/konto"]]);
  });

  test("a streak of 0 and no trips are shown as that", async () => {
    const server = api();
    show(server, await server.signIn("Ada"), everyItem("anyone"));

    const { tab } = await open(server, undefined);

    expect(items(tab)).toEqual(ALL);
    expect(group(tab, "Statistik").querySelector("dl")?.textContent).toBe(
      "Spelade0Vinst %0Nuvarande svit0Längsta svit0",
    );
    expect(text(tab)).toContain("Inga resor än.");
  });

  test("the holder sees everything, and whom each item is shown to", async () => {
    const server = api();
    const holder = await ada(server);
    show(server, holder, { statistics: "anyone", recentTrips: "nobody" });

    const { tab } = await open(server, holder);

    expect(items(tab)).toEqual(ALL);
    const notes = [...page(tab).querySelectorAll(".profile-visibility")];
    expect(notes.map((each) => each.textContent)).toEqual([
      "Syns för alla, även utan konto",
      "Syns bara för dig",
    ]);
    expect(links(tab)).toEqual([["Ändra vem som ser vad", "/konto/installningar"]]);
    expect(buttons(tab)).toEqual([]);
  });

  test("the page title has the username only while the profile is open", async () => {
    const server = api();
    const { tab } = await open(server, await ada(server));
    expect(document.title).toBe("Åkle – Ada");

    await click(page(tab).querySelector<HTMLElement>('a[href="/konto/installningar"]')!);

    expect(document.title).toBe("Åkle – Konto");
  });

  test("a holder who hasn't been asked is led to the question", async () => {
    const server = api();
    const holder = await ada(server);
    forgetAnswer(server, holder);

    const { tab } = await open(server, holder);

    expect(text(tab)).toStartWith(
      "AdaÄn så länge ser andra bara ditt användarnamn.Svara på frågan om din profil",
    );
    expect(links(tab)).toEqual([["Svara på frågan om din profil", "/konto"]]);
    expect(items(tab)).toEqual(ALL);
    expect(text(tab)).not.toContain("Syns");
  });

  test("the player ID of a device without an account isn't sent", async () => {
    const server = api();
    await ada(server);
    const storage = memoryStorage();
    storage.setItem("akle:player", JSON.stringify(PLAYER_ID));
    const recorder = recordingFetch(server);

    await openTab(storage, recorder.fetch, {
      path: "/profil",
      search: "?namn=Ada",
      accountsOpen: true,
    });

    const [asked] = recorder.requests.filter(({ path }) => path === "/api/profiles/Ada");
    expect(asked?.headers).toEqual({});
  });
});

describe("a profile that can't be shown", () => {
  const NO_PROFILE = "ProfilProfilen finns inte. Kontot kan ha bytt namn eller raderats.";

  test("an unknown name isn't repeated", async () => {
    const { tab } = await open(api(), undefined, "?namn=Bluff%20och%20båg");

    expect(text(tab)).toBe(NO_PROFILE);
    expect(document.title).toBe("Åkle – Profil");
  });

  test.each(["", "?namn=", "?namn=%20", "?x=Ada"])(
    "an address without a name: %p",
    async (query) => {
      const { tab, profileCalls } = await open(api(), undefined, query);

      expect(text(tab)).toBe(NO_PROFILE);
      expect(profileCalls()).toEqual([]);
    },
  );

  test("while accounts are closed nothing is asked", async () => {
    const { tab, profileCalls } = await open(api(), undefined, "?namn=Ada", {
      accountsOpen: false,
    });

    expect(text(tab)).toBe(
      "ProfilKonton är inte öppna än. Spelet fungerar precis som vanligt utan.",
    );
    expect(profileCalls()).toEqual([]);
  });

  test("an unreachable server can be tried again", async () => {
    const server = api();
    show(server, await ada(server), { statistics: "anyone" });
    const recorder = recordingFetch(server);
    recorder.intercept = () => new Response(null, { status: 503 });
    const tab = await openTab(memoryStorage(), recorder.fetch, {
      path: "/profil",
      search: "?namn=Ada",
      accountsOpen: true,
    });
    expect(text(tab)).toBe("ProfilProfilen kan inte visas just nu.Försök igen");
    expect(alert(tab)).toBe("Profilen kan inte visas just nu.");

    const retry = buttonNamed(page(tab), "Försök igen");
    const saidFirst = page(tab).querySelector('[role="alert"]');
    await press(retry);
    expect(alert(tab)).toBe("Profilen kan inte visas just nu.");
    // An alert is read out when it is added to the page, so the same words need a new one.
    expect(page(tab).querySelector('[role="alert"]')).not.toBe(saidFirst);
    expect(document.activeElement).toBe(retry);

    recorder.intercept = undefined;
    await press(buttonNamed(page(tab), "Försök igen"));
    expect(heading(tab)).toBe("Ada");
    expect(items(tab)).toEqual(["Statistik"]);
    expect(document.activeElement).toBe(page(tab).querySelector("h2"));
  });
});

describe("becoming friends from the profile", () => {
  test("a request waits for an answer", async () => {
    const server = api();
    await ada(server);
    const { tab } = await open(server, await server.signIn("Bo"));

    await press(buttonNamed(page(tab), "Skicka vänförfrågan"));

    expect(notice(tab)).toBe("Förfrågan till Ada är skickad.");
    expect(text(tab)).toContain("Din vänförfrågan väntar på svar.");
    expect(buttons(tab)).toEqual([]);
    expect(document.activeElement).toBe(page(tab).querySelector("h2"));
  });

  test("a declined request looks the same as one that waits", async () => {
    const server = api();
    const holder = await ada(server);
    const bo = await server.signIn("Bo");
    await ask(server, bo, holder);
    const waiting = text((await open(server, bo)).tab);
    const { fetch } = recordingFetch(server, { cookie: holder.cookie });
    const lists = await loadFriends(fetch, holder.id);
    if (lists.kind !== "ok") throw new Error(lists.kind);
    await dropFriendRequest(fetch, holder.id, lists.value.incoming[0]!.id);

    expect(text((await open(server, bo)).tab)).toBe(waiting);
    expect(waiting).toBe("AdaDin vänförfrågan väntar på svar.Den här profilen är privat.");
  });

  test("accepting shows what is for friends, and the header's dot goes", async () => {
    const server = api();
    const holder = await ada(server);
    const bo = await server.signIn("Bo");
    await ask(server, holder, bo);
    const { tab } = await open(server, bo);
    expect(text(tab)).toContain("Ada vill bli vän med dig.");
    expect(items(tab)).toEqual([]);
    expect(tab.querySelector(".account-dot")).not.toBeNull();

    await press(buttonNamed(page(tab), "Bli vänner"));

    expect(notice(tab)).toBe("Du och Ada är vänner.");
    expect(buttons(tab)).toEqual(["✓Vänner"]);
    expect(items(tab)).toEqual(ALL);
    expect(document.activeElement).toBe(page(tab).querySelector("h2"));
    expect(tab.querySelector(".account-dot")).toBeNull();
  });

  test("a second press while the first is on its way does nothing", async () => {
    const server = api();
    await ada(server);
    const { tab, recorder } = await open(server, await server.signIn("Bo"));
    const sent = Promise.withResolvers<undefined>();
    recorder.intercept = ({ path }) =>
      path === "/api/friends/requests" ? sent.promise : undefined;

    const button = buttonNamed(page(tab), "Skicka vänförfrågan");
    await press(button);
    expect(button.getAttribute("aria-disabled")).toBe("true");
    await press(button);
    sent.resolve(undefined);
    await settle();

    expect(recorder.calls().filter((each) => each === "POST /api/friends/requests")).toHaveLength(
      1,
    );
    expect(notice(tab)).toBe("Förfrågan till Ada är skickad.");
  });

  test.each([
    [
      "Skicka vänförfrågan",
      "Det går inte att skicka fler. Du kan ha högst 100 vänner och 20 förfrågningar som väntar på svar.",
    ],
    ["Bli vänner", "Det går inte, för en av er har redan 100 vänner."],
  ])("a reached limit at %s is said, and the button stays", async (label, message) => {
    const server = api();
    const holder = await ada(server);
    const bo = await server.signIn("Bo");
    if (label === "Bli vänner") await ask(server, holder, bo);
    const { tab, recorder } = await open(server, bo);
    recorder.intercept = ({ path }) =>
      path === "/api/friends/requests" ? new Response(null, { status: 409 }) : undefined;

    await press(buttonNamed(page(tab), label));

    expect(alert(tab)).toBe(message);
    expect(document.activeElement?.textContent).toBe(label);
  });

  test("asked, but with the profile then unavailable, the heading takes the focus", async () => {
    const server = api();
    await ada(server);
    const { tab, recorder } = await open(server, await server.signIn("Bo"));
    recorder.intercept = ({ path }) =>
      path.includes("/profiles/") ? new Response(null, { status: 503 }) : undefined;

    await press(buttonNamed(page(tab), "Skicka vänförfrågan"));

    expect(buttons(tab)).toEqual(["Försök igen"]);
    expect(document.activeElement).toBe(page(tab).querySelector("h2"));
  });

  test("a name given up meanwhile shows that there is no profile", async () => {
    const server = api();
    const holder = await ada(server);
    const { tab } = await open(server, await server.signIn("Bo"));
    server.sqlite.run("DELETE FROM players WHERE id_hash = ?1", [holder.playerHash]);

    await press(buttonNamed(page(tab), "Skicka vänförfrågan"));

    expect(text(tab)).toStartWith("ProfilProfilen finns inte.");
  });
});

describe("someone who takes no friend requests", () => {
  const OFF = "Ada tar inte emot vänförfrågningar.";
  const PRIVATE_AND_OFF = "Den här profilen är privat och tar inte emot vänförfrågningar.";
  const takeNoRequests = ({ sqlite }: Server, { id }: SignedInDevice) =>
    sqlite.run("UPDATE accounts SET accepts_friend_requests = 0 WHERE id = ?1", [id]);

  test.each(["a stranger", "signed out"])("says so instead of the way to ask, %s", async (who) => {
    const server = api();
    takeNoRequests(server, await ada(server));
    const { tab } = await open(
      server,
      who === "a stranger" ? await server.signIn("Bo") : undefined,
    );

    expect(text(tab)).toBe(`Ada${PRIVATE_AND_OFF}`);
    expect(buttons(tab)).toEqual([]);
    expect(links(tab)).toEqual([]);
  });

  test.each(["not asked", "nobody", "friends"] as const)(
    "a stranger learns nothing of why there is nothing else: %s",
    async (reason) => {
      const server = api();
      const holder = await ada(server);
      takeNoRequests(server, holder);
      if (reason === "not asked") forgetAnswer(server, holder);
      else show(server, holder, everyItem(reason));

      const { tab } = await open(server, await server.signIn("Bo"));

      expect(text(tab)).toBe(`Ada${PRIVATE_AND_OFF}`);
    },
  );

  test("says it by name on a profile with something to see", async () => {
    const server = api();
    const holder = await ada(server);
    takeNoRequests(server, holder);
    show(server, holder, { statistics: "anyone" });

    const { tab } = await open(server, await server.signIn("Bo"));

    expect(text(tab)).toStartWith(`Ada${OFF}Statistik`);
    expect(text(tab)).not.toContain("privat");
  });

  test("isn't said to someone whose session is over, who may be a friend", async () => {
    const server = api();
    takeNoRequests(server, await ada(server));
    const bo = await server.signIn("Bo");
    server.sqlite.run("DELETE FROM sessions");

    const { tab } = await open(server, bo);

    expect(text(tab)).toEndWith("AdaDen här profilen är privat.");
  });

  test("looks the same to someone waiting and someone declined, and as before", async () => {
    const pages = [];
    for (const [declined, off] of [
      [false, false],
      [false, true],
      [true, true],
    ]) {
      const server = api();
      const holder = await ada(server);
      const bo = await server.signIn("Bo");
      await ask(server, bo, holder);
      if (declined) server.sqlite.run("UPDATE friend_requests SET declined_at = 1");
      if (off) takeNoRequests(server, holder);
      pages.push(text((await open(server, bo)).tab));
    }

    expect(new Set(pages)).toEqual(
      new Set(["AdaDin vänförfrågan väntar på svar.Den här profilen är privat."]),
    );
  });

  test("still becomes a friend of someone they have asked", async () => {
    const server = api();
    const holder = await ada(server);
    const bo = await server.signIn("Bo");
    await ask(server, holder, bo);
    takeNoRequests(server, holder);
    const { tab } = await open(server, bo);

    await press(buttonNamed(page(tab), "Bli vänner"));

    expect(notice(tab)).toBe("Du och Ada är vänner.");
    expect(items(tab)).toEqual(ALL);
  });

  test("turned off since the page was opened, it is read out, and shown once", async () => {
    const server = api();
    const holder = await ada(server);
    const { tab } = await open(server, await server.signIn("Bo"));
    takeNoRequests(server, holder);

    await press(buttonNamed(page(tab), "Skicka vänförfrågan"));

    expect(notice(tab)).toBe(OFF);
    expect(text(tab)).toBe(`${OFF}AdaDen här profilen är privat.`);
    expect(buttons(tab)).toEqual([]);
    expect(document.activeElement).toBe(page(tab).querySelector("h2"));
  });
});

describe("removing a friend from their profile", () => {
  const dialog = (tab: HTMLElement) => tab.querySelector<HTMLElement>("dialog");
  const title = (tab: HTMLElement) => page(tab).querySelector("h2");
  const friendships = ({ sqlite }: Server) =>
    sqlite.query<{ n: number }, []>("SELECT COUNT(*) / 2 AS n FROM friendships").get()!.n;
  const isRemoval = ({ method }: { method: string }) => method === "DELETE";

  /** Ada's profile as her friend Bo sees it, who may have an open invite link. */
  async function asFriend({ link = false } = {}) {
    const server = api();
    const holder = await ada(server);
    const bo = await server.signIn("Bo");
    await ask(server, holder, bo);
    await ask(server, bo, holder);
    if (link) await createInvite(recordingFetch(server, { cookie: bo.cookie }).fetch, bo.id);
    const opened = await open(server, bo);
    expect(items(opened.tab)).toEqual(ALL);
    const removals = () => opened.recorder.requests.filter(isRemoval);
    return { server, holder, bo, removals, ...opened };
  }
  const FRIENDS = "Vänner med Ada, ta bort";
  const askToRemove = (tab: HTMLElement) => press(buttonNamed(page(tab), FRIENDS));
  const confirm = (tab: HTMLElement) => press(buttonNamed(dialog(tab)!, "Ta bort vän"));
  const STRANGER = "AdaSkicka vänförfråganDen här profilen är privat.";

  test("is confirmed, and then shows what a stranger sees", async () => {
    const { server, tab } = await asFriend();

    await askToRemove(tab);
    expect(dialog(tab)?.textContent).toContain("Ta bort Ada som vän?");
    expect(dialog(tab)?.textContent).toContain("Ada får inget meddelande.");
    expect(dialog(tab)?.textContent).not.toContain("vänlänk");
    expect(friendships(server)).toBe(1);
    await confirm(tab);

    expect(friendships(server)).toBe(0);
    expect(dialog(tab)).toBeNull();
    expect(notice(tab)).toBe("Ada är inte längre din vän.");
    expect(text(tab)).toBe(`Ada är inte längre din vän.${STRANGER}`);
    expect(document.activeElement).toBe(title(tab));
  });

  test("says that an open invite link closes, and closes it", async () => {
    const { server, tab } = await asFriend({ link: true });

    await askToRemove(tab);
    expect(dialog(tab)?.textContent).toContain("Din vänlänk stängs");
    await confirm(tab);

    expect(server.sqlite.query("SELECT * FROM friend_invites").all()).toEqual([]);
  });

  test.each(["Avbryt", "Stäng"])("%s changes nothing and gives the focus back", async (way) => {
    const { server, tab, profileCalls } = await asFriend();
    const before = profileCalls().length;

    await askToRemove(tab);
    await press(buttonNamed(dialog(tab)!, way));

    expect(dialog(tab)).toBeNull();
    expect(friendships(server)).toBe(1);
    expect(document.activeElement?.ariaLabel).toBe(FRIENDS);
    expect(profileCalls()).toHaveLength(before);
  });

  test("ended elsewhere before the press, it is said without asking", async () => {
    const { server, tab, removals } = await asFriend();
    server.sqlite.run("DELETE FROM friendships");

    await askToRemove(tab);

    expect(dialog(tab)).toBeNull();
    expect(notice(tab)).toBe("Ada är inte längre din vän.");
    expect(text(tab)).toBe(`Ada är inte längre din vän.${STRANGER}`);
    expect(removals()).toEqual([]);
    expect(document.activeElement).toBe(title(tab));
  });

  describe("once another friend has taken the name", () => {
    async function nameTaken() {
      const opened = await asFriend();
      const { server, holder, bo } = opened;
      const cy = await server.signIn("Cy");
      await ask(server, cy, bo);
      await ask(server, bo, cy);
      for (const [account, username] of [
        [holder, "Eva"],
        [cy, "Ada"],
      ] as const) {
        const renamed = await server.send("PUT", "/api/account/username", {
          body: JSON.stringify({ username }),
          headers: account.accountHeaders,
        });
        expect(renamed.status).toBe(200);
      }
      const friendsLeft = async () => {
        const { fetch } = recordingFetch(server, { cookie: bo.cookie });
        const lists = await loadFriends(fetch, bo.id);
        return lists.kind === "ok" ? lists.value.friends.map(({ username }) => username) : lists;
      };
      return { ...opened, friendsLeft };
    }

    test("the friend whose profile it was is removed, by their name as it is now", async () => {
      const { tab, friendsLeft } = await nameTaken();

      await askToRemove(tab);
      expect(dialog(tab)?.textContent).toContain("Ta bort Eva som vän?");
      await confirm(tab);

      expect(await friendsLeft()).toEqual(["Ada"]);
      expect(notice(tab)).toBe("Eva är inte längre din vän.");
    });

    test("nobody is asked about if that friendship has ended", async () => {
      const { server, holder, tab, removals, friendsLeft } = await nameTaken();
      server.sqlite.run("DELETE FROM friendships WHERE ?1 IN (account_id, friend_id)", [holder.id]);

      await askToRemove(tab);

      expect(dialog(tab)).toBeNull();
      expect(removals()).toEqual([]);
      expect(await friendsLeft()).toEqual(["Ada"]);
    });
  });

  test("works with a server from before the profile had the friend's ID", async () => {
    const { server, bo } = await asFriend();
    const { tab, recorder } = await open(server, bo, "?namn=Ada", {}, ({ path }) =>
      path.includes("/profiles/")
        ? Response.json({ username: "Ada", viewer: "friend" })
        : undefined,
    );
    recorder.intercept = undefined;

    await askToRemove(tab);
    await confirm(tab);

    expect(friendships(server)).toBe(0);
  });

  test("ended elsewhere while it is asked, it is done all the same", async () => {
    const { server, tab } = await asFriend();
    await askToRemove(tab);
    server.sqlite.run("DELETE FROM friendships");

    await confirm(tab);

    expect(text(tab)).toBe(`Ada är inte längre din vän.${STRANGER}`);
  });

  test("friends that can't be loaded leave everything as it is", async () => {
    const { tab, recorder } = await asFriend();
    recorder.intercept = ({ path }) =>
      path === "/api/friends" ? new Response(null, { status: 503 }) : undefined;

    await askToRemove(tab);

    expect(dialog(tab)).toBeNull();
    expect(alert(tab)).toBe("Det gick inte just nu. Försök igen.");
    expect(items(tab)).toEqual(ALL);
    expect(document.activeElement?.ariaLabel).toBe(FRIENDS);
  });

  describe("a removal whose reply is lost", () => {
    async function loseReply({ arrives }: { arrives: boolean }) {
      const opened = await asFriend();
      const { fetch } = recordingFetch(opened.server, { cookie: opened.bo.cookie });
      opened.recorder.intercept = async (request) => {
        if (!isRemoval(request)) return undefined;
        if (arrives) await fetch(request.path, request as RequestInit);
        throw new TypeError("Failed to fetch");
      };
      await askToRemove(opened.tab);
      await confirm(opened.tab);
      expect(alert(opened.tab)).toBe("Det gick inte just nu. Försök igen.");
      expect(friendships(opened.server)).toBe(arrives ? 0 : 1);
      return opened;
    }

    test("can be tried again", async () => {
      const { tab, recorder } = await loseReply({ arrives: true });
      recorder.intercept = undefined;

      await confirm(tab);

      expect(text(tab)).toBe(`Ada är inte längre din vän.${STRANGER}`);
      expect(document.activeElement).toBe(title(tab));
    });

    test("shows that the friendship ended once the question is closed", async () => {
      const { tab } = await loseReply({ arrives: true });

      await press(buttonNamed(dialog(tab)!, "Avbryt"));

      expect(text(tab)).toBe(STRANGER);
      expect(document.activeElement).toBe(title(tab));
    });

    test("leaves the friend, and the focus, if it never arrived", async () => {
      const { tab } = await loseReply({ arrives: false });

      await press(buttonNamed(dialog(tab)!, "Avbryt"));

      expect(items(tab)).toEqual(ALL);
      expect(document.activeElement?.ariaLabel).toBe(FRIENDS);
    });

    test("is found out also when the question was closed before it failed", async () => {
      const { server, tab, recorder, bo } = await asFriend();
      const { fetch } = recordingFetch(server, { cookie: bo.cookie });
      const lost = Promise.withResolvers<undefined>();
      recorder.intercept = async (request) => {
        if (!isRemoval(request)) return undefined;
        await lost.promise;
        await fetch(request.path, request as RequestInit);
        throw new TypeError("Failed to fetch");
      };
      await askToRemove(tab);
      await confirm(tab);
      await press(buttonNamed(dialog(tab)!, "Stäng"));
      expect(items(tab)).toEqual(ALL);

      lost.resolve(undefined);
      await settle();

      expect(text(tab)).toBe(STRANGER);
    });
  });

  test("further presses while one is on its way do nothing", async () => {
    const { tab, recorder, removals } = await asFriend();
    const held = {
      friends: Promise.withResolvers<undefined>(),
      removal: Promise.withResolvers<undefined>(),
    };
    recorder.intercept = (request) =>
      request.path === "/api/friends"
        ? held.friends.promise
        : isRemoval(request)
          ? held.removal.promise
          : undefined;

    await askToRemove(tab);
    await askToRemove(tab);
    held.friends.resolve(undefined);
    await settle();
    expect(recorder.calls().filter((each) => each === "GET /api/friends")).toHaveLength(1);
    expect(page(tab).querySelectorAll("dialog")).toHaveLength(1);

    await confirm(tab);
    await confirm(tab);
    held.removal.resolve(undefined);
    await settle();
    expect(removals()).toHaveLength(1);
    expect(notice(tab)).toBe("Ada är inte längre din vän.");
  });

  test.each(["before the question", "at the answer"])(
    "a session found over %s takes the friend's view away",
    async (when) => {
      const { server, tab } = await asFriend();
      if (when === "at the answer") await askToRemove(tab);
      server.sqlite.run("DELETE FROM sessions");

      await (when === "at the answer" ? confirm(tab) : askToRemove(tab));

      expect(dialog(tab)).toBeNull();
      expect(alert(tab)).toBe("Du är utloggad. Logga in igen.");
      expect(items(tab)).toEqual([]);
      expect(buttons(tab)).toEqual([]);
      expect(friendships(server)).toBe(1);
      expect(document.activeElement).toBe(title(tab));
    },
  );

  test("the question isn't put to whoever views the page next", async () => {
    const { tab, storage } = await asFriend();
    await askToRemove(tab);

    storage.removeItem("akle:account");
    await tellOtherTabs("akle:account");

    expect(dialog(tab)).toBeNull();
    expect(text(tab)).toBe(
      "AdaLogga in för att skicka en vänförfrågan.Den här profilen är privat.",
    );
  });
});

describe("a session that is over", () => {
  const endSessions = ({ sqlite }: Server) => sqlite.run("DELETE FROM sessions");

  test("the profile is shown as to anyone, with a way to log in again", async () => {
    const server = api();
    const holder = await ada(server);
    show(server, holder, { statistics: "anyone" });
    const bo = await server.signIn("Bo");
    await ask(server, holder, bo);
    await ask(server, bo, holder);
    endSessions(server);

    const { tab, profileCalls } = await open(server, bo);

    expect(alert(tab)).toBe("Du är utloggad. Logga in igen.");
    expect(heading(tab)).toBe("Ada");
    expect(items(tab)).toEqual(["Statistik"]);
    // Bo may well be a friend: nothing offers to ask Ada.
    expect(links(tab)).toEqual([["Logga in igen", "/konto"]]);
    expect(profileCalls().at(-1)?.headers).toEqual({});
    expect(profileCalls().length).toBeLessThanOrEqual(2);
  });

  test("found when asking to be friends, it takes the friend's view away", async () => {
    const server = api();
    await ada(server);
    const { tab } = await open(server, await server.signIn("Bo"));
    endSessions(server);

    await press(buttonNamed(page(tab), "Skicka vänförfrågan"));

    expect(alert(tab)).toBe("Du är utloggad. Logga in igen.");
    expect(buttons(tab)).toEqual([]);
    expect(document.activeElement).toBe(page(tab).querySelector("h2"));
  });

  test("signing out in another tab takes away what only a friend sees at once", async () => {
    const server = api();
    const holder = await ada(server);
    const bo = await server.signIn("Bo");
    await ask(server, holder, bo);
    await ask(server, bo, holder);
    const { tab, storage, recorder } = await open(server, bo);
    expect(items(tab)).toEqual(ALL);
    const reply = Promise.withResolvers<undefined>();
    recorder.intercept = () => reply.promise;

    storage.removeItem("akle:account");
    await tellOtherTabs("akle:account");
    expect(text(tab)).toBe("AdaLaddar…");

    reply.resolve(undefined);
    await settle();
    expect(text(tab)).toBe(
      "AdaLogga in för att skicka en vänförfrågan.Den här profilen är privat.",
    );
  });

  describe("what was said to one viewer isn't said to the next", () => {
    async function bosView() {
      const server = api();
      await ada(server);
      const opened = await open(server, await server.signIn("Bo"));
      const signOutElsewhere = async () => {
        opened.storage.removeItem("akle:account");
        await tellOtherTabs("akle:account");
      };
      return { ...opened, signOutElsewhere };
    }
    const SIGNED_OUT = "AdaLogga in för att skicka en vänförfrågan.Den här profilen är privat.";

    test("that the request was sent", async () => {
      const { tab, signOutElsewhere } = await bosView();
      await press(buttonNamed(page(tab), "Skicka vänförfrågan"));
      expect(notice(tab)).toBe("Förfrågan till Ada är skickad.");

      await signOutElsewhere();

      expect(text(tab)).toBe(SIGNED_OUT);
    });

    test("that it couldn't be sent", async () => {
      const { tab, recorder, signOutElsewhere } = await bosView();
      recorder.intercept = ({ path }) =>
        path === "/api/friends/requests" ? new Response(null, { status: 409 }) : undefined;
      await press(buttonNamed(page(tab), "Skicka vänförfrågan"));
      expect(alert(tab)).toStartWith("Det går inte att skicka fler.");

      await signOutElsewhere();

      expect(text(tab)).toBe(SIGNED_OUT);
    });

    test("that it was sent, when the answer comes only after signing out", async () => {
      const { tab, recorder, signOutElsewhere } = await bosView();
      const sent = Promise.withResolvers<undefined>();
      recorder.intercept = ({ path }) =>
        path === "/api/friends/requests" ? sent.promise : undefined;
      await press(buttonNamed(page(tab), "Skicka vänförfrågan"));

      await signOutElsewhere();
      sent.resolve(undefined);
      await settle();

      expect(text(tab)).toBe(SIGNED_OUT);
    });
  });
});

describe("going from one profile to another", () => {
  const goTo = async (path: string) => {
    window.history.pushState(null, "", path);
    await act(async () => window.dispatchEvent(new dom.window.PopStateEvent("popstate")));
  };

  test("each shows its own, and a late answer for the first is dropped", async () => {
    const server = api();
    show(server, await ada(server), { statistics: "anyone" });
    await server.signIn("Bo");
    const late = Promise.withResolvers<undefined>();
    const recorder = recordingFetch(server);
    recorder.intercept = ({ path }) => (path === "/api/profiles/Ada" ? late.promise : undefined);
    window.history.replaceState(null, "", "/profil?namn=Ada");
    const tab = await openTab(memoryStorage(), recorder.fetch, {
      path: "/profil",
      search: "?namn=Ada",
      accountsOpen: true,
    });
    expect(text(tab)).toBe("ProfilLaddar…");

    await goTo("/profil?namn=Bo");
    await settle();
    expect(heading(tab)).toBe("Bo");
    late.resolve(undefined);
    await settle();
    expect(heading(tab)).toBe("Bo");
    expect(items(tab)).toEqual([]);

    await goTo("/profil?namn=Ada");
    await settle();
    expect(heading(tab)).toBe("Ada");
    expect(items(tab)).toEqual(["Statistik"]);

    await goTo("/profil");
    await settle();
    expect(heading(tab)).toBe("Profil");
    window.history.replaceState(null, "", `${TEST_SITE}/`);
  });
});

describe("the question about the profile in the header", () => {
  const icon = (tab: HTMLElement) => tab.querySelector<HTMLElement>(".account-open")!;

  test("shows as a dot until it is answered", async () => {
    const server = api();
    const holder = await ada(server);
    forgetAnswer(server, holder);

    const { tab } = await open(server, holder, "", { path: "/" });
    expect(icon(tab).getAttribute("aria-label")).toBe("Konto, en fråga om din profil");
    expect(icon(tab).querySelector(".account-dot")).not.toBeNull();

    await click(icon(tab));
    await click(buttonNamed(tab, "Visa för mina vänner"));
    expect(icon(tab).getAttribute("aria-label")).toBe("Konto");
    expect(icon(tab).querySelector(".account-dot")).toBeNull();

    const { tab: other } = await open(server, await server.signIn("Bo"), "", { path: "/" });
    expect(icon(other).getAttribute("aria-label")).toBe("Konto");
    expect(icon(other).querySelector(".account-dot")).toBeNull();
  });

  /** Ada, asked on this device while the answer is given elsewhere. */
  async function answeredElsewhere() {
    const server = api();
    const holder = await ada(server);
    forgetAnswer(server, holder);
    const opened = await open(server, holder, "", { path: "/" });
    expect(icon(opened.tab).querySelector(".account-dot")).not.toBeNull();
    server.sqlite.run("INSERT INTO profile_visibility VALUES (?, 'nobody', 'nobody', 0)", [
      holder.id,
    ]);
    const syncs = () =>
      opened.recorder.calls().filter((call) => call === "POST /api/account/sync").length;
    return { ...opened, syncs };
  }

  test("goes once the account page finds it answered on another device", async () => {
    const { tab, syncs } = await answeredElsewhere();
    const before = syncs();

    await click(icon(tab));

    expect(tab.querySelector(".account-invite")).toBeNull();
    expect(icon(tab).getAttribute("aria-label")).toBe("Konto");
    expect(icon(tab).querySelector(".account-dot")).toBeNull();
    expect(syncs()).toBe(before + 1);
  });

  test("isn't asked for over and over while a sync still says that it waits", async () => {
    const { tab, recorder, syncs } = await answeredElsewhere();
    const before = syncs();
    recorder.intercept = ({ path }) =>
      path === "/api/account/sync"
        ? Response.json({
            revision: 1,
            username: "Ada",
            rejected: [],
            friendRequests: 0,
            askAboutProfile: true,
          })
        : undefined;

    await click(icon(tab));
    await settle();

    expect(icon(tab).querySelector(".account-dot")).not.toBeNull();
    expect(syncs()).toBe(before + 1);
  });

  test("answered in another tab, it goes once this one opens the account page", async () => {
    const server = api();
    const holder = await ada(server);
    forgetAnswer(server, holder);
    const { tab, storage, recorder } = await open(server, holder, "", { path: "/" });
    const other = await openTab(storage, recorder.fetch, { path: "/konto", accountsOpen: true });

    await click(buttonNamed(other, "Visa för mina vänner"));
    await tellOtherTabs("akle:account");
    expect(icon(other).querySelector(".account-dot")).toBeNull();

    await click(icon(tab));
    expect(icon(tab).getAttribute("aria-label")).toBe("Konto");
    expect(icon(tab).querySelector(".account-dot")).toBeNull();
  });

  test("is named beside the friend requests", async () => {
    const server = api();
    const holder = await ada(server);
    forgetAnswer(server, holder);
    await ask(server, await server.signIn("Bo"), holder);

    const one = await open(server, holder, "", { path: "/" });
    expect(icon(one.tab).getAttribute("aria-label")).toBe(
      "Konto, 1 vänförfrågan och en fråga om din profil",
    );

    await ask(server, await server.signIn("Cia"), holder);
    const two = await open(server, holder, "", { path: "/" });
    expect(icon(two.tab).getAttribute("aria-label")).toBe(
      "Konto, 2 vänförfrågningar och en fråga om din profil",
    );
  });
});

test("from the question to what a friend, a stranger and anyone see", async () => {
  const server = api();
  const holder = await ada(server);
  forgetAnswer(server, holder);
  const bo = await server.signIn("Bo");
  await ask(server, holder, bo);
  await ask(server, bo, holder);
  const cy = await server.signIn("Cy");
  const seenBy = async (viewer: SignedInDevice | undefined) =>
    items((await open(server, viewer)).tab);
  expect(await seenBy(bo)).toEqual([]);

  const { tab: account } = await open(server, holder, "", { path: "/konto" });
  await press(buttonNamed(account, "Visa för mina vänner"));
  expect(await seenBy(bo)).toEqual(ALL);
  expect(await seenBy(cy)).toEqual([]);
  expect(await seenBy(undefined)).toEqual([]);

  const { tab: settings } = await open(server, holder, "", { path: "/konto/installningar" });
  const statistics = settings.querySelector<HTMLElement>('[aria-label="Vem ser din statistik?"]')!;
  await press(buttonNamed(statistics, "Alla"));
  expect(await seenBy(undefined)).toEqual(["Statistik"]);
  expect(await seenBy(cy)).toEqual(["Statistik"]);
  expect(await seenBy(bo)).toEqual(ALL);
});
