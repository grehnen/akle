import { useState } from "react";
import { setAcceptsFriendRequests } from "../../accounts/accountClient";
import type { AccountDevice } from "../../accounts/signIn";
import { INVITE_DAYS } from "../../api/accountContract";
import { ViewSwitch } from "../ViewSwitch";
import { NOT_SAVED } from "./messages";
import { saveSetting } from "./saveSetting";
import { Setting } from "./Setting";

const CHOICES = [
  { view: "off", name: "Av" },
  { view: "on", name: "På" },
] as const;

/**
 * Whether other players can ask to be friends. As with who sees the profile, a press saves at once
 * but shows as chosen only when the server has it.
 */
export function FriendRequestsSection({
  device: { fetch },
  accountId,
  accepts,
  onChanged,
  onSessionOver,
}: {
  device: AccountDevice;
  accountId: string;
  accepts: boolean;
  /** What the server now has. */
  onChanged: (accepts: boolean) => void;
  onSessionOver: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  // Also the choice shown as made is sent, as the server may have another by now.
  const choose = async (wanted: boolean) => {
    if (busy) return;
    setFailed(false);
    setBusy(true);
    const saved = await saveSetting(
      fetch,
      accountId,
      () => setAcceptsFriendRequests(fetch, accountId, wanted),
      (account) => account.acceptsFriendRequests,
    );
    setBusy(false);
    if (saved.kind === "signed-out") {
      onSessionOver();
      return;
    }
    if (saved.kind === "known") onChanged(saved.value);
    setFailed(saved.kind === "unknown" || saved.value !== wanted);
  };

  return (
    <Setting
      id="account-friend-requests"
      name="Vänförfrågningar"
      note={accepts ? "Andra kan skicka till dig" : "Andra kan inte skicka till dig"}
    >
      <ViewSwitch
        label="Ta emot vänförfrågningar"
        views={CHOICES}
        chosen={accepts ? "on" : "off"}
        busy={busy}
        onChoose={(choice) => void choose(choice === "on")}
      />
      {failed && (
        <p role="alert" className="account-error">
          {NOT_SAVED}
        </p>
      )}
      <p className="account-note">
        När de är av kan bara den som har din vänlänk bli din vän. En vänlänk gäller i {INVITE_DAYS}{" "}
        dagar. Du kan ändå skicka egna förfrågningar, och svara på dem du redan har fått.
      </p>
    </Setting>
  );
}
