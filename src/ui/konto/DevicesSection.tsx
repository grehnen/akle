import { useState } from "react";
import { endOtherSessions } from "../../accounts/accountClient";
import type { AccountDevice } from "../../accounts/signIn";
import { Setting } from "./Setting";

/** How many devices the account is signed in on, and signing out all but this one. */
export function DevicesSection({
  device,
  accountId,
  otherSessions,
  onOthersSignedOut,
  onSessionOver,
}: {
  device: AccountDevice;
  accountId: string;
  otherSessions: number;
  onOthersSignedOut: () => void;
  onSessionOver: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  const signOutOthers = async () => {
    if (busy) return;
    setFailed(false);
    setBusy(true);
    const reply = await endOtherSessions(device.fetch, accountId);
    setBusy(false);
    if (reply.kind === "ok") onOthersSignedOut();
    else if (reply.kind === "signed-out") onSessionOver();
    else setFailed(true);
  };

  return (
    <Setting
      id="account-devices"
      name="Enheter"
      note={
        otherSessions === 0
          ? "Inloggad bara på den här enheten"
          : `Inloggad på ${otherSessions + 1} enheter`
      }
      button={
        otherSessions > 0 && (
          <button
            type="button"
            className="account-secondary"
            aria-label="Logga ut de andra enheterna"
            aria-disabled={busy}
            onClick={() => void signOutOthers()}
          >
            Logga ut de andra
          </button>
        )
      }
    >
      {failed && (
        <p role="alert" className="account-error">
          Det gick inte att logga ut de andra enheterna just nu. Försök igen.
        </p>
      )}
    </Setting>
  );
}
