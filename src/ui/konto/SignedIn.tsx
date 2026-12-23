import { isAnythingParked } from "../../accounts/parkedDevice";
import { readSignedInAccount } from "../../accounts/signedInAccount";
import type { AccountDevice } from "../../accounts/signIn";
import type { AccountResponse } from "../../api/accountContract";
import type { Clock } from "../../engine/clock";
import type { SaveFile } from "../saveFile";
import { AccountDataSection } from "./AccountDataSection";
import { DevicesSection } from "./DevicesSection";
import { PasskeySection } from "./PasskeySection";
import { StepHeading } from "./StepHeading";
import { UsernameSection } from "./UsernameSection";

/** The account's own page: a section for each thing there is to see or change. */
export function SignedIn({
  device,
  account,
  clock,
  saveFile,
  onChanged,
  onLeft,
  onSessionOver,
}: {
  device: AccountDevice;
  account: AccountResponse;
  clock: Clock;
  saveFile: SaveFile;
  /** Something about the account has changed, as the notice says; empty when a section says it. */
  onChanged: (account: AccountResponse, notice: string) => void;
  /** The device is no longer signed in, as the notice says. */
  onLeft: (notice: string) => void;
  /** The server says the session has ended. */
  onSessionOver: () => void;
}) {
  // Changed on another device, the name reaches this one with a sync.
  const username = readSignedInAccount(device.storage)?.username ?? account.username;
  const setAside = isAnythingParked(device.storage);
  const statisticsNow = setAside
    ? "Enheten visar sin egen statistik igen."
    : "Statistiken på enheten finns kvar.";
  return (
    <>
      <StepHeading>Konto</StepHeading>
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
        account={{ id: account.id, username }}
        passkeys={account.passkeys}
        clock={clock}
        onChanged={(passkeys) => onChanged({ ...account, passkeys }, "")}
        onSessionOver={onSessionOver}
      />
      <DevicesSection
        device={device}
        accountId={account.id}
        otherSessions={account.otherSessions}
        setAside={setAside}
        onOthersSignedOut={() =>
          onChanged({ ...account, otherSessions: 0 }, "Alla andra enheter är utloggade.")
        }
        onSignedOut={() => onLeft(`Du är utloggad. ${statisticsNow}`)}
        onSessionOver={onSessionOver}
      />
      <AccountDataSection
        device={device}
        account={{ id: account.id, username }}
        hasPasskey={account.passkeys.length > 0}
        clock={clock}
        saveFile={saveFile}
        setAside={setAside}
        onDeleted={() => onLeft(`Kontot är raderat. ${statisticsNow}`)}
        onSessionOver={onSessionOver}
      />
    </>
  );
}
