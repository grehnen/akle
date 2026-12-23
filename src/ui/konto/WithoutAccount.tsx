import { useState } from "react";
import { type AccountDevice, continueWithoutAccount } from "../../accounts/signIn";

/** _Fortsätt utan konto_, for a device whose session is over, or with statistics set aside. */
export function WithoutAccount({
  device,
  setAside,
  onContinued,
}: {
  device: AccountDevice;
  /** Whether statistics of the device's own are set aside, and come back with it. */
  setAside: boolean;
  onContinued: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [noRoom, setNoRoom] = useState(false);
  const leave = async () => {
    if (busy) return;
    setNoRoom(false);
    setBusy(true);
    const left = await continueWithoutAccount(device);
    setBusy(false);
    if (left) onContinued();
    else setNoRoom(true);
  };
  return (
    <section className="account-section">
      <p>
        {setAside
          ? "Enhetens egen statistik är undansparad. Den kommer tillbaka om du fortsätter utan konto."
          : "Statistiken på enheten finns kvar om du fortsätter utan konto."}
      </p>
      <button
        type="button"
        className="account-secondary"
        aria-disabled={busy}
        onClick={() => void leave()}
      >
        Fortsätt utan konto
      </button>
      {noRoom && (
        <p role="alert" className="account-error">
          Webbläsaren har inte plats för att ta tillbaka statistiken. Frigör utrymme och försök
          igen.
        </p>
      )}
    </section>
  );
}
