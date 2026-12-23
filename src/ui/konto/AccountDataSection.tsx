import { useEffect, useRef, useState } from "react";
import { loadAccountExport } from "../../accounts/accountClient";
import { type AccountDevice, deleteAccount } from "../../accounts/signIn";
import type { AccountName } from "../../api/accountContract";
import type { Clock } from "../../engine/clock";
import { Modal } from "../Modal";
import type { SaveFile } from "../saveFile";
import { ConfirmLogin } from "./ConfirmLogin";
import { useReturnFocus } from "./focus";

const EXPORT_FILE_NAME = "akle-konto.json";

/** _Din data_: what is set aside on the device, the account's export, and deleting it. */
export function AccountDataSection({
  device,
  account,
  hasPasskey,
  clock,
  saveFile,
  setAside,
  onDeleted,
  onSessionOver,
}: {
  device: AccountDevice;
  account: AccountName;
  hasPasskey: boolean;
  clock: Clock;
  saveFile: SaveFile;
  setAside: boolean;
  onDeleted: () => void;
  onSessionOver: () => void;
}) {
  const [deleting, setDeleting] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState<string>();

  const exportData = async () => {
    if (exporting) return;
    setError(undefined);
    setExporting(true);
    const reply = await loadAccountExport(device.fetch, account.id);
    setExporting(false);
    if (reply.kind === "ok") saveFile(EXPORT_FILE_NAME, JSON.stringify(reply.value, null, 2));
    else if (reply.kind === "signed-out") onSessionOver();
    else setError("Det gick inte att exportera din data just nu. Försök igen senare.");
  };

  return (
    <section className="account-section" aria-labelledby="account-data">
      <h3 id="account-data">Din data</h3>
      {setAside && (
        <p>Enhetens egen statistik är undansparad och kommer tillbaka när du loggar ut.</p>
      )}
      <p>Exportera det som Åkles server har sparat om ditt konto, eller radera kontot.</p>
      <p>
        Det här är inte med i exporten: hashen av kakan som håller dig inloggad, uppgifterna om
        mejlade koder, påbörjade försök att lägga till en passkey och vänförfrågningar du har tagit
        tillbaka.
      </p>
      <div className="account-actions">
        <button
          type="button"
          className="account-secondary"
          aria-disabled={exporting}
          onClick={() => void exportData()}
        >
          Exportera
        </button>
        <button type="button" className="account-secondary" onClick={() => setDeleting(true)}>
          Radera kontot
        </button>
      </div>
      {error !== undefined && (
        <p role="alert" className="account-error">
          {error}
        </p>
      )}
      {deleting && (
        <DeleteDialog
          device={device}
          account={account}
          hasPasskey={hasPasskey}
          clock={clock}
          setAside={setAside}
          onDeleted={onDeleted}
          onSessionOver={onSessionOver}
          onClose={() => setDeleting(false)}
        />
      )}
    </section>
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
              className="account-secondary"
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
            Dina dagliga resultat räknas kvar i fördelningen som anonyma siffror.{" "}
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
