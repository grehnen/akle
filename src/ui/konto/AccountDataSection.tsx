import { useState } from "react";
import { loadAccountExport } from "../../accounts/accountClient";
import type { AccountDevice } from "../../accounts/signIn";
import type { SaveFile } from "../saveFile";

const EXPORT_FILE_NAME = "akle-konto.json";

/** _Din data_: the account's export. What it leaves out is in the privacy notice. */
export function AccountDataSection({
  device,
  accountId,
  saveFile,
  onSessionOver,
}: {
  device: AccountDevice;
  accountId: string;
  saveFile: SaveFile;
  onSessionOver: () => void;
}) {
  const [exporting, setExporting] = useState(false);
  const [failed, setFailed] = useState(false);

  const exportData = async () => {
    if (exporting) return;
    setFailed(false);
    setExporting(true);
    const reply = await loadAccountExport(device.fetch, accountId);
    setExporting(false);
    if (reply.kind === "ok") saveFile(EXPORT_FILE_NAME, JSON.stringify(reply.value, null, 2));
    else if (reply.kind === "signed-out") onSessionOver();
    else setFailed(true);
  };

  return (
    <section className="account-section" aria-labelledby="account-data">
      <h3 id="account-data">Din data</h3>
      <p>Ladda ner det som Åkles server har sparat om ditt konto.</p>
      <button
        type="button"
        className="account-secondary"
        aria-disabled={exporting}
        onClick={() => void exportData()}
      >
        Exportera
      </button>
      {failed && (
        <p role="alert" className="account-error">
          Det gick inte att exportera din data just nu. Försök igen senare.
        </p>
      )}
    </section>
  );
}
