import { useEffect, useRef, useState } from "react";
import { isDeleted, readLastAccount, readSignedInAccount } from "../accounts/signedInAccount";
import { type ApiFetch, loadPlayerData } from "../globalStats/apiClient";
import { playerCaller } from "../globalStats/caller";
import { withdrawFromGlobalStats } from "../globalStats/withdraw";
import { readPlayerId } from "../globalStats/playerId";
import type { ResultSender } from "../globalStats/resultSender";
import type { KeyValueStorage } from "../progress/storage";
import { AppLink } from "./AppLink";
import { Modal } from "./Modal";
import type { SaveFile } from "./saveFile";
import { SETTINGS_PATH } from "./paths";
import { useCopyToast } from "./useCopyToast";
import "./YourData.css";

/** What Din data needs from the device: its storage, the API, the tab's sender and downloads. */
export type YourDataDevice = {
  storage: KeyValueStorage;
  fetch: ApiFetch;
  sender: ResultSender;
  saveFile: SaveFile;
};

const EXPORT_FILE_NAME = "akle-din-data.json";

/**
 * The privacy notice's Din data section: what Åkle's server holds for this device's player.
 * A joined player can see their ID, export their data and withdraw (_Lämna_), which erases it; without an
 * ID on the device the server has nothing on it. An account's data is on the account page instead,
 * which this leads to, also from a device that has signed out: the account is still there.
 */
export function YourData({ device }: { device?: YourDataDevice }) {
  const [playerId, setPlayerId] = useState(() => device && readPlayerId(device.storage));
  // Another tab may join or withdraw meanwhile.
  const sender = device?.sender;
  const storage = device?.storage;
  useEffect(
    () => storage && sender?.subscribe(() => setPlayerId(readPlayerId(storage))),
    [sender, storage],
  );
  const account = storage && readSignedInAccount(storage);
  const last = storage && readLastAccount(storage);
  const lastAccount = last && !isDeleted(last) ? last : undefined;

  return (
    <section className="privacy-section your-data" aria-labelledby="privacy-your-data">
      <h3 id="privacy-your-data">Din data</h3>
      {account && (
        <p>
          Du har kontot <strong>{account.username}</strong>. Exportera eller radera det på{" "}
          <AppLink href={SETTINGS_PATH}>kontosidan</AppLink>.
        </p>
      )}
      {!account && device && playerId && (
        <JoinedData
          key={playerId}
          device={device}
          playerId={playerId}
          onWithdrawn={() => setPlayerId(readPlayerId(device.storage))}
        />
      )}
      {!account && lastAccount && (
        <p>
          Du har varit inloggad på kontot <strong>{lastAccount.username}</strong>. Logga in på{" "}
          <AppLink href={SETTINGS_PATH}>kontosidan</AppLink> om du vill exportera eller radera det.
        </p>
      )}
      {!account && !lastAccount && !playerId && (
        <p>Du har inte gått med, så Åkles server har inga uppgifter om dig.</p>
      )}
    </section>
  );
}

function JoinedData({
  device,
  playerId,
  onWithdrawn,
}: {
  device: YourDataDevice;
  playerId: string;
  onWithdrawn: () => void;
}) {
  const [idShown, setIdShown] = useState(false);
  const [idToggled, setIdToggled] = useState(false);
  const showIdButton = useRef<HTMLButtonElement>(null);
  const hideIdButton = useRef<HTMLButtonElement>(null);
  // Visa and Dölj swap places, so focus moves to the one that takes the pressed one's place.
  useEffect(() => {
    if (idToggled) (idShown ? hideIdButton : showIdButton).current?.focus();
  }, [idShown, idToggled]);
  const toggleId = (shown: boolean) => {
    setIdShown(shown);
    setIdToggled(true);
  };
  const [confirming, setConfirming] = useState(false);
  const [withdrawing, setWithdrawing] = useState(false);
  const [error, setError] = useState<string>();
  const { toast, copy } = useCopyToast();

  async function exportData() {
    setError(undefined);
    const reply = await loadPlayerData(device.fetch, playerCaller(playerId));
    if (reply.kind !== "ok") {
      setError("Det gick inte att exportera din data just nu. Försök igen senare.");
      return;
    }
    device.saveFile(EXPORT_FILE_NAME, JSON.stringify(reply.value, null, 2));
  }

  async function withdraw() {
    setError(undefined);
    setWithdrawing(true);
    const withdrew = await withdrawFromGlobalStats(device);
    setWithdrawing(false);
    setConfirming(false);
    if (withdrew) onWithdrawn();
    else {
      setError(
        "Det gick inte att lämna global statistik just nu, så du är kvar med samma ID. Försök igen senare.",
      );
    }
  }

  const errorMessage = (
    <p role="alert" className="your-data-error">
      {error}
    </p>
  );

  return (
    <>
      <p>Du är med i global statistik och topplistor.</p>
      {idShown ? (
        <div className="your-data-id">
          <code>{playerId}</code>
          <button type="button" onClick={() => void copy(playerId)}>
            Kopiera
          </button>
          <button type="button" ref={hideIdButton} onClick={() => toggleId(false)}>
            Dölj
          </button>
          <p role="status" aria-live="polite" className="your-data-toast">
            {toast}
          </p>
          <p className="your-data-warning">Den som har ditt ID kan läsa och radera din data.</p>
        </div>
      ) : (
        <p className="your-data-id">
          Ditt spelar-ID visas inte förrän du ber om det.{" "}
          <button type="button" ref={showIdButton} onClick={() => toggleId(true)}>
            Visa
          </button>
        </p>
      )}
      <div className="your-data-actions">
        <button type="button" onClick={() => void exportData()}>
          Exportera
        </button>
        <button type="button" className="your-data-leave" onClick={() => setConfirming(true)}>
          Lämna global statistik
        </button>
      </div>
      {/* While the dialog is open the page behind it is inert, so it says so itself. */}
      {error !== undefined && !confirming && errorMessage}
      {confirming && (
        <Modal
          label="Lämna global statistik"
          className="leave-modal"
          onClose={() => !withdrawing && setConfirming(false)}
          footer={
            <>
              <button type="button" disabled={withdrawing} onClick={() => void exportData()}>
                Exportera först
              </button>
              <button type="button" disabled={withdrawing} onClick={() => setConfirming(false)}>
                Avbryt
              </button>
              <button
                type="button"
                className="your-data-leave"
                disabled={withdrawing}
                onClick={() => void withdraw()}
              >
                Radera och lämna
              </button>
            </>
          }
        >
          <h2 className="leave-heading">Lämna global statistik?</h2>
          <p>
            Ditt ID, ditt smeknamn och alla dina resultat raderas direkt från Åkles server, och du
            försvinner från topplistorna. Det går inte att ångra.
          </p>
          <p>
            Dina resultat på dagliga resor räknas fortfarande med i den globala statistiken, som
            anonyma siffror som inte går att koppla till dig.
          </p>
          <p>
            Ditt spel och din statistik på den här enheten finns kvar. Går du med igen får du ett
            nytt ID.
          </p>
          {withdrawing && <p role="status">Raderar…</p>}
          {error !== undefined && errorMessage}
        </Modal>
      )}
    </>
  );
}
