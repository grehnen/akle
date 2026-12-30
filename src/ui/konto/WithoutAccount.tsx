import { useState } from "react";
import { type AccountDevice, continueWithoutAccount } from "../../accounts/signIn";
import { Choice } from "./Choice";

/** _Fortsätt utan konto_, for a device whose session is over, or with statistics set aside. */
export function WithoutAccount({
  device,
  setAside,
  losing,
  onContinued,
  onNowLosing,
}: {
  device: AccountDevice;
  /** Whether statistics of the device's own are set aside, and come back with it. */
  setAside: boolean;
  /** Whether results are lost by it that logging in again would save. */
  losing: boolean;
  onContinued: () => void;
  /** Since this was shown, there are results to lose by it: show it again. */
  onNowLosing: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [noRoom, setNoRoom] = useState(false);
  const leave = async () => {
    if (busy) return;
    setNoRoom(false);
    setBusy(true);
    const outcome = await continueWithoutAccount(device, { losing });
    setBusy(false);
    if (outcome === "left") onContinued();
    else if (outcome === "losing") onNowLosing();
    else setNoRoom(true);
  };
  return (
    <div className="account-ways-on">
      <Choice name="Fortsätt utan konto" busy={busy} onChoose={() => void leave()}>
        {setAside
          ? "Enhetens egen statistik kommer tillbaka. En daglig resa som du har börjat på med kontot försvinner."
          : "Statistiken på enheten finns kvar."}
        {losing && (
          <>
            {" "}
            <span className="account-error">
              {setAside
                ? "Resultat som inte har synkats går förlorade."
                : "Resultat som inte har skickats kommer aldrig med på topplistorna."}
            </span>
          </>
        )}
      </Choice>
      {noRoom && (
        <p role="alert" className="account-error">
          Webbläsaren har inte plats för att ta tillbaka statistiken. Frigör utrymme och försök
          igen.
        </p>
      )}
    </div>
  );
}
