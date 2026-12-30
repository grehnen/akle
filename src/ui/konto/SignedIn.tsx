import { isAnythingSetAside } from "../../accounts/setAsideDevice";
import { readSignedInAccount } from "../../accounts/signedInAccount";
import type { AccountDevice } from "../../accounts/signIn";
import type { AccountResponse } from "../../api/accountContract";
import type { Clock } from "../../engine/clock";
import { type ReactNode, useState } from "react";
import type { SaveFile } from "../saveFile";
import { TabRow, tabId, tabPanelId } from "../TabRow";
import { AccountDataSection } from "./AccountDataSection";
import { DeleteAccount } from "./DeleteAccount";
import { DevicesSection } from "./DevicesSection";
import { FriendsSection } from "./FriendsSection";
import { Identity } from "./Identity";
import { PasskeySection } from "./PasskeySection";
import { StepHeading } from "./StepHeading";
import { UsernameSection } from "./UsernameSection";

type Tab = "friends" | "settings";
const TABS_ID = "account";

/** The account's own page: who is signed in, their friends, and in a tab of its own what to change. */
export function SignedIn({
  device,
  account,
  clock,
  saveFile,
  invite,
  onChanged,
  onLeft,
  onSessionOver,
}: {
  device: AccountDevice;
  account: AccountResponse;
  clock: Clock;
  saveFile: SaveFile;
  /** The invite link the player came by, if any. */
  invite?: ReactNode;
  /** Something about the account has changed, as the notice says; empty when a section says it. */
  onChanged: (account: AccountResponse, notice: string) => void;
  /** The device is no longer signed in, as the notice says. */
  onLeft: (notice: string) => void;
  /** The server says the session has ended. */
  onSessionOver: () => void;
}) {
  const [tab, setTab] = useState<Tab>("friends");
  // Changed on another device, the name reaches this one with a sync.
  const username = readSignedInAccount(device.storage)?.username ?? account.username;
  const setAside = isAnythingSetAside(device.storage);
  const statisticsNow = setAside
    ? "Enheten visar sin egen statistik igen."
    : "Statistiken på enheten finns kvar.";
  const requests = device.accountSync.friendRequests();
  const name = { id: account.id, username };
  const panel = (id: Tab, children: ReactNode) => (
    <div
      role="tabpanel"
      id={tabPanelId(TABS_ID, id)}
      aria-labelledby={tabId(TABS_ID, id)}
      className="account-panel"
      hidden={tab !== id}
    >
      {children}
    </div>
  );
  return (
    <>
      <StepHeading>Konto</StepHeading>
      {invite}
      <Identity
        device={device}
        username={username}
        setAside={setAside}
        onSignedOut={() => onLeft(`Du är utloggad. ${statisticsNow}`)}
        onSessionOver={onSessionOver}
      />
      <TabRow
        label="Konto"
        idPrefix={TABS_ID}
        tabs={[
          { id: "friends", name: requests > 0 ? `Vänner (${requests})` : "Vänner" },
          { id: "settings", name: "Inställningar" },
        ]}
        selected={tab}
        onSelect={setTab}
      />
      {panel(
        "friends",
        <FriendsSection device={device} accountId={account.id} onSessionOver={onSessionOver} />,
      )}
      {panel(
        "settings",
        <>
          <UsernameSection
            device={device}
            accountId={account.id}
            username={username}
            onChanged={(changed) =>
              onChanged({ ...account, username: changed }, "Användarnamnet är sparat.")
            }
            onSessionOver={onSessionOver}
          />
          <PasskeySection
            device={device}
            account={name}
            passkeys={account.passkeys}
            clock={clock}
            onChanged={(passkeys) => onChanged({ ...account, passkeys }, "")}
            onSessionOver={onSessionOver}
          />
          <DevicesSection
            device={device}
            accountId={account.id}
            otherSessions={account.otherSessions}
            onOthersSignedOut={() =>
              onChanged({ ...account, otherSessions: 0 }, "Alla andra enheter är utloggade.")
            }
            onSessionOver={onSessionOver}
          />
          <AccountDataSection
            device={device}
            accountId={account.id}
            saveFile={saveFile}
            onSessionOver={onSessionOver}
          />
          <DeleteAccount
            device={device}
            account={name}
            hasPasskey={account.passkeys.length > 0}
            clock={clock}
            setAside={setAside}
            onDeleted={() =>
              // Without room to take it off the device, the page says so itself.
              onLeft(
                readSignedInAccount(device.storage)?.deleted
                  ? ""
                  : `Kontot är raderat. ${statisticsNow}`,
              )
            }
            onSessionOver={onSessionOver}
          />
        </>,
      )}
    </>
  );
}
