import { type ComponentProps, useEffect, useRef, useState } from "react";
import { type AccountDevice, deleteAccount } from "../../accounts/signIn";
import type { AccountName } from "../../api/accountContract";
import type { Clock } from "../../engine/clock";
import { Modal } from "../Modal";
import { ConfirmLogin } from "./ConfirmLogin";
import { useReturnFocus } from "./focus";
import { Setting } from "./Setting";

/** _Radera kontot_, and the dialog that asks first. */
export function DeleteAccount(props: Omit<ComponentProps<typeof DeleteDialog>, "onClose">) {
  const [asking, setAsking] = useState(false);
  return (
    <Setting
      id="account-delete"
      name="Radera kontot"
      note="Går inte att ångra"
      button={
        <button
          type="button"
          className="account-secondary account-danger"
          aria-label="Radera kontot"
          onClick={() => setAsking(true)}
        >
          Radera
        </button>
      }
    >
      {asking && <DeleteDialog {...props} onClose={() => setAsking(false)} />}
    </Setting>
  );
}

function DeleteDialog({
  device,
  account,
  hasPasskey,
  clock,
  setAside,
  onDeleted,
  onSessionOver,
  onClose,
}: {
  device: AccountDevice;
  account: AccountName;
  hasPasskey: boolean;
  clock: Clock;
  setAside: boolean;
  onDeleted: () => void;
  onSessionOver: () => void;
  onClose: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [failed, setFailed] = useState(false);
  useReturnFocus();

  // Closed while the code is being checked, the dialog must not go on to delete anything.
  const isOpen = useRef(false);
  useEffect(() => {
    isOpen.current = true;
    return () => {
      isOpen.current = false;
    };
  }, []);

  const erase = async () => {
    if (busy || !isOpen.current) return;
    setFailed(false);
    setBusy(true);
    const outcome = await deleteAccount(device);
    setBusy(false);
    if (outcome === "deleted") onDeleted();
    else if (outcome === "signed-out") onSessionOver();
    else if (outcome === "login-needed") setConfirming(true);
    else {
      setConfirming(false);
      setFailed(true);
    }
  };

  return (
    <Modal
      label="Radera kontot"
      className="account-dialog"
      onClose={onClose}
      footer={
        confirming ? undefined : (
          <>
            <button type="button" aria-disabled={busy} onClick={() => !busy && onClose()}>
              Avbryt
            </button>
            <button
              type="button"
              className="account-secondary account-danger"
              aria-disabled={busy}
              onClick={() => void erase()}
            >
              Radera kontot
            </button>
          </>
        )
      }
    >
      {confirming ? (
        <>
          <h2>Bekräfta att det är du</h2>
          <ConfirmLogin
            fetch={device.fetch}
            clock={clock}
            account={account}
            hasPasskey={hasPasskey}
            submitLabel="Radera kontot"
            onConfirmed={() => void erase()}
          />
        </>
      ) : (
        <>
          <h2>Radera kontot?</h2>
          <p>
            Kontot, passkeys, vänner, synkad statistik och alla resultat raderas direkt, och du
            försvinner från topplistorna. Det går inte att ångra.
          </p>
          <p>
            Dina dagliga resultat räknas kvar i den globala statistiken som anonyma siffror.{" "}
            {setAside
              ? "Enheten visar sin egen statistik igen, och en daglig resa som du har börjat på försvinner."
              : "Statistiken på den här enheten finns kvar."}
          </p>
        </>
      )}
      {busy && <p role="status">Raderar…</p>}
      {failed && (
        <p role="alert" className="account-error">
          Det gick inte att radera kontot just nu. Försök igen senare.
        </p>
      )}
    </Modal>
  );
}
