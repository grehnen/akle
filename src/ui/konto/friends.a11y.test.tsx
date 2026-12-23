import { afterEach, describe, expect, test } from "bun:test";
import { act, type ReactNode } from "react";
import type { Root } from "react-dom/client";
import type { FriendsResponse } from "../../api/accountContract";
import { globalStatsOver } from "../../globalStats/globalStats";
import { memoryStorage } from "../../progress/storage";
import { setUpAxe } from "../../testSupport/axe";

const { dom, seriousViolationsOnPage } = await setUpAxe();
const { createRoot } = await import("react-dom/client");
const { ConfirmDialog } = await import("./ConfirmDialog");
const { ConfirmLogin } = await import("./ConfirmLogin");
const { FriendsSection } = await import("./FriendsSection");
const { InviteView } = await import("./InviteView");
const { LogIn } = await import("./LogIn");
const { PasskeySection } = await import("./PasskeySection");
const { StepHeading } = await import("./StepHeading");
const { AccountIcon } = await import("../AccountIcon");

const nothing = () => {};
const account = { id: "acc-1", username: "Ada" };
const passkeys = [
  { id: "key-1", createdAt: 0, lastUsedAt: null },
  { id: "key-2", createdAt: 60_000, lastUsedAt: 120_000 },
];
const lists: FriendsResponse = {
  friends: [
    { id: "f-1", username: "Bo", since: 0 },
    { id: "f-2", username: "Ceta", since: 0 },
  ],
  incoming: [{ id: "f-3", username: "Disa", sentAt: 0 }],
  outgoing: [{ id: "f-4", username: "Egil", sentAt: 0 }],
  invite: { token: "A".repeat(22), expiresAt: 0 },
};

const friends = (answer: () => Response) => {
  const storage = memoryStorage();
  const device = { storage, ...globalStatsOver(storage, async () => answer()) };
  return <FriendsSection device={device} accountId="acc-1" onSessionOver={nothing} />;
};
const invite = (answer: () => Response, signedIn = true) => (
  <InviteView
    fetch={async () => answer()}
    token="token"
    account={signedIn ? account : undefined}
    onAccepted={nothing}
    onPutAway={nothing}
    onSessionOver={nothing}
  />
);
const failing = () => new Response(null, { status: 500 });
const passkeySection = (listed: typeof passkeys) => {
  const storage = memoryStorage();
  return (
    <PasskeySection
      device={{ storage, ...globalStatsOver(storage, async () => failing()) }}
      account={account}
      passkeys={listed}
      clock={() => 0}
      onChanged={nothing}
      onSessionOver={nothing}
    />
  );
};

const states: Record<string, ReactNode> = {
  "every list of friends": friends(() => Response.json(lists)),
  "no friends yet": friends(() =>
    Response.json({ friends: [], incoming: [], outgoing: [], invite: null }),
  ),
  "friends that can't be loaded": friends(failing),
  "an invite": invite(() => Response.json({ username: "Bo" })),
  "an invite while signed out": invite(() => Response.json({ username: "Bo" }), false),
  "a closed invite": invite(() => new Response(null, { status: 404 })),
  "an invite that can't be loaded": invite(failing),
  passkeys: passkeySection(passkeys),
  "no passkeys": passkeySection([]),
  "a question before removing": (
    <ConfirmDialog
      heading="Ta bort Bo som vän?"
      confirmLabel="Ta bort vän"
      onConfirm={async () => undefined}
      onClose={nothing}
    >
      <p>Ni syns inte längre.</p>
    </ConfirmDialog>
  ),
  "logging in with a passkey": (
    <LogIn
      fetch={async () => failing()}
      endedAccount={undefined}
      onSent={nothing}
      onLoggedIn={nothing}
    />
  ),
  "confirming with a passkey": (
    <ConfirmLogin
      fetch={async () => failing()}
      clock={() => 0}
      account={account}
      hasPasskey
      submitLabel="Fortsätt"
      onConfirmed={nothing}
    />
  ),
  "the icon with requests waiting": (
    <a href="/konto" aria-label="Konto, 2 vänförfrågningar">
      <AccountIcon dot />
    </a>
  ),
};

let root: Root | undefined;
afterEach(() => {
  act(() => root?.unmount());
  Reflect.deleteProperty(globalThis, "PublicKeyCredential");
  Reflect.deleteProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT");
});

describe("passkeys and friends have no serious accessibility faults", () => {
  test.each(Object.entries(states))("%s", async (_state, body) => {
    Object.assign(globalThis, {
      IS_REACT_ACT_ENVIRONMENT: true,
      PublicKeyCredential: function PublicKeyCredential() {},
    });
    // jsdom has no modal dialogs.
    dom.window.HTMLDialogElement.prototype.showModal = function showModal() {
      this.setAttribute("open", "");
    };
    dom.window.document.body.innerHTML = '<main><h1>Åkle</h1><div id="page"></div></main>';
    root = createRoot(dom.window.document.getElementById("page")!);
    await act(async () =>
      root?.render(
        <article className="account-page">
          <StepHeading>Konto</StepHeading>
          {body}
        </article>,
      ),
    );
    await act(async () => new Promise((resolve) => setTimeout(resolve, 5)));

    expect(dom.window.document.getElementById("page")?.textContent).not.toContain("Laddar");
    expect(await seriousViolationsOnPage()).toEqual([]);
  });
});
