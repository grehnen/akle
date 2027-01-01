import { tellPasskeysUsername } from "../../accounts/passkeys";
import { isAnythingSetAside } from "../../accounts/setAsideDevice";
import { readSignedInAccount } from "../../accounts/signedInAccount";
import type { AccountDevice } from "../../accounts/signIn";
import type { AccountResponse } from "../../api/accountContract";
import type { Clock } from "../../engine/clock";
import { type ReactNode, useEffect, useRef } from "react";
import type { SaveFile } from "../saveFile";
import { AppLink } from "../AppLink";
import { FRIENDS_PATH, SETTINGS_PATH } from "../paths";
import { AccountDataSection } from "./AccountDataSection";
import { DeleteAccount } from "./DeleteAccount";
import { DevicesSection } from "./DevicesSection";
import { EmailSection } from "./EmailSection";
import { FriendRequestsSection } from "./FriendRequestsSection";
import { FriendsSection } from "./FriendsSection";
import { useFocusNext } from "./focus";
import { Identity } from "./Identity";
import { PasskeySection } from "./PasskeySection";
import { ProfileQuestion } from "./ProfileQuestion";
import { ProfileSection } from "./ProfileSection";
import { SettingGroup } from "./Setting";
import { StepHeading } from "./StepHeading";
import { UsernameSection } from "./UsernameSection";

export type AccountTab = "friends" | "settings";

/**
 * The account's own page: who is signed in, their friends, and in a tab of its own what to change.
 * Each tab has an address, so they are links; both stay on the page, so that nothing in them is
 * lost by a switch.
 */
export function SignedIn({
  tab,
  device,
  account,
  clock,
  saveFile,
  invite,
  onChanged,
  onLeft,
  onSessionOver,
}: {
  tab: AccountTab;
  device: AccountDevice;
  account: AccountResponse;
  clock: Clock;
  saveFile: SaveFile;
  /** The invite link the player came by, if any. */
  invite?: ReactNode;
  /**
   * Something about the account has changed, as the notice says; empty when a section says it.
   * `change` gets the account as it is by then, as another change may have come in meanwhile.
   */
  onChanged: (change: (now: AccountResponse) => AccountResponse, notice: string) => void;
  /** The device is no longer signed in, as the notice says. */
  onLeft: (notice: string) => void;
  /** The server says the session has ended. */
  onSessionOver: () => void;
}) {
  // Changed on another device, the name reaches this one with a sync.
  const username = readSignedInAccount(device.storage)?.username ?? account.username;
  // On every visit, not only after a change here: it may have been made on another device. The
  // server's name, as the one kept on this device may be older.
  const hasPasskey = account.passkeys.length > 0;
  useEffect(() => {
    if (hasPasskey) void tellPasskeysUsername({ id: account.id, username: account.username });
  }, [hasPasskey, account.id, account.username]);
  // The dot on the header's icon is from the last sync, and the question may have been answered since,
  // on another device or in another tab. Only once for each answer, so a sync that still disagrees
  // isn't followed by another.
  const { accountSync } = device;
  const asked = account.profile !== null;
  useEffect(() => {
    if (asked === accountSync.asksAboutProfile()) void accountSync.sync("load");
  }, [asked, accountSync]);
  const setAside = isAnythingSetAside(device.storage);
  const statisticsNow = setAside
    ? "Enheten visar sin egen statistik igen."
    : "Statistiken på enheten finns kvar.";
  const heading = useRef<HTMLHeadingElement>(null);
  const focusHeading = useFocusNext(heading);
  const requests = accountSync.friendRequests();
  const name = { id: account.id, username };
  const tabLink = (id: AccountTab, path: string, label: string) => (
    <AppLink href={path} aria-current={tab === id ? "page" : undefined}>
      {label}
    </AppLink>
  );
  return (
    <>
      <StepHeading headingRef={heading}>Konto</StepHeading>
      {invite}
      {/* Not asked yet; a Worker from before profiles leaves it out, and can't take an answer. */}
      {account.profile === null && (
        <ProfileQuestion
          device={device}
          accountId={account.id}
          onAnswered={(profile, notice) => {
            onChanged((now) => ({ ...now, profile }), notice);
            focusHeading();
          }}
          onSessionOver={onSessionOver}
        />
      )}
      <Identity
        device={device}
        username={username}
        setAside={setAside}
        onSignedOut={() => onLeft(`Du är utloggad. ${statisticsNow}`)}
        onSessionOver={onSessionOver}
      />
      <nav className="account-tabs" aria-label="Konto">
        {tabLink("friends", FRIENDS_PATH, requests > 0 ? `Vänner (${requests})` : "Vänner")}
        {tabLink("settings", SETTINGS_PATH, "Inställningar")}
      </nav>
      <div className="account-panel" hidden={tab !== "friends"}>
        <FriendsSection device={device} accountId={account.id} onSessionOver={onSessionOver} />
      </div>
      <div className="account-panel" hidden={tab !== "settings"}>
        <SettingGroup heading="Profil">
          <UsernameSection
            device={device}
            accountId={account.id}
            username={username}
            onChanged={(changed) =>
              onChanged((now) => ({ ...now, username: changed }), "Användarnamnet är sparat.")
            }
            onSessionOver={onSessionOver}
          />
          {account.profile && (
            <ProfileSection
              device={device}
              accountId={account.id}
              username={username}
              profile={account.profile}
              onChanged={(profile) => {
                onChanged((now) => ({ ...now, profile }), "");
                // The question takes the settings' place.
                if (profile === null) focusHeading();
              }}
              onSessionOver={onSessionOver}
            />
          )}
        </SettingGroup>
        {/* A Worker from before the setting leaves it out, and can't change it. */}
        {account.acceptsFriendRequests !== undefined && (
          <SettingGroup heading="Vänner">
            <FriendRequestsSection
              device={device}
              accountId={account.id}
              accepts={account.acceptsFriendRequests}
              onChanged={(acceptsFriendRequests) =>
                onChanged((now) => ({ ...now, acceptsFriendRequests }), "")
              }
              onSessionOver={onSessionOver}
            />
          </SettingGroup>
        )}
        <SettingGroup heading="Inloggning">
          <EmailSection
            device={device}
            account={name}
            hasPasskey={hasPasskey}
            clock={clock}
            otherSessions={account.otherSessions}
            onSessionOver={onSessionOver}
          />
          <PasskeySection
            device={device}
            account={name}
            passkeys={account.passkeys}
            clock={clock}
            onChanged={(change) =>
              onChanged((now) => ({ ...now, passkeys: change(now.passkeys) }), "")
            }
            onSessionOver={onSessionOver}
          />
          <DevicesSection
            device={device}
            accountId={account.id}
            otherSessions={account.otherSessions}
            onOthersSignedOut={() =>
              onChanged((now) => ({ ...now, otherSessions: 0 }), "Alla andra enheter är utloggade.")
            }
            onSessionOver={onSessionOver}
          />
        </SettingGroup>
        <SettingGroup heading="Kontot">
          <AccountDataSection
            device={device}
            accountId={account.id}
            saveFile={saveFile}
            onSessionOver={onSessionOver}
          />
          <DeleteAccount
            device={device}
            account={name}
            hasPasskey={hasPasskey}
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
        </SettingGroup>
      </div>
    </>
  );
}
