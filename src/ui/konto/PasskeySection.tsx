import { useRef, useState } from "react";
import { loadAccount, removePasskey } from "../../accounts/accountClient";
import { makePasskey, passkeysSupported } from "../../accounts/passkeys";
import type { AccountDevice } from "../../accounts/signIn";
import type { AccountName, PasskeySummary } from "../../api/accountContract";
import type { Clock } from "../../engine/clock";
import { Modal } from "../Modal";
import { ConfirmDialog } from "./ConfirmDialog";
import { ConfirmLogin } from "./ConfirmLogin";
import { useFocusNext, useReturnFocus } from "./focus";
import { passkeyAddError } from "./messages";

const dateAndTime = new Intl.DateTimeFormat("sv-SE", { dateStyle: "long", timeStyle: "short" });

/**
 * The account's passkeys, to add to or remove from. In a browser without support it only lists
 * those there are, as one on a lost device can still need removing.
 */
export function PasskeySection({
  device,
  account,
  passkeys,
  clock,
  onChanged,
  onSessionOver,
}: {
  device: AccountDevice;
  account: AccountName;
  passkeys: PasskeySummary[];
  clock: Clock;
  onChanged: (passkeys: PasskeySummary[]) => void;
  onSessionOver: () => void;
}) {
  const { fetch } = device;
  const [busy, setBusy] = useState(false);
  const [news, setNews] = useState("");
  const [error, setError] = useState<string>();
  /** Adding one needs a recent login: first that is confirmed, then the passkey made. */
  const [dialog, setDialog] = useState<"confirm" | "add">();
  const [removing, setRemoving] = useState<PasskeySummary>();
  const heading = useRef<HTMLHeadingElement>(null);
  const focusHeading = useFocusNext(heading);

  const supported = passkeysSupported();
  if (!supported && passkeys.length === 0 && news === "") return null;

  const add = async () => {
    if (busy) return;
    setNews("");
    setError(undefined);
    setBusy(true);
    const attempt = await makePasskey(fetch, account.id);
    // Only the server knows how it is listed.
    const reloaded = attempt.kind === "ok" ? await loadAccount(fetch, account.id) : undefined;
    setBusy(false);
    if (attempt.kind === "refused" && attempt.status === 403) {
      setDialog("confirm");
    } else if (attempt.kind === "signed-out") {
      onSessionOver();
    } else if (attempt.kind !== "ok") {
      setError(passkeyAddError(attempt));
    } else {
      setDialog(undefined);
      if (reloaded?.kind === "ok") onChanged(reloaded.value.passkeys);
      setNews(
        reloaded?.kind === "ok"
          ? "Passkeyn är tillagd."
          : "Passkeyn är tillagd. Ladda om sidan för att se den.",
      );
    }
  };

  const remove = async ({ id }: PasskeySummary) => {
    const reply = await removePasskey(fetch, account.id, id);
    if (reply.kind === "signed-out") {
      onSessionOver();
      return undefined;
    }
    if (reply.kind !== "ok") return "Det gick inte att ta bort passkeyn just nu. Försök igen.";
    setRemoving(undefined);
    setError(undefined);
    onChanged(passkeys.filter((passkey) => passkey.id !== id));
    setNews("Passkeyn är borttagen.");
    focusHeading();
    return undefined;
  };

  const addButton = (
    <button
      type="button"
      className={dialog ? "account-primary" : "account-secondary"}
      autoFocus={dialog === "add"}
      aria-disabled={busy}
      onClick={() => void add()}
    >
      Lägg till passkey
    </button>
  );
  const problem = error !== undefined && (
    <p role="alert" className="account-error">
      {error}
    </p>
  );

  return (
    <section className="account-section" aria-labelledby="account-passkeys">
      <h3 id="account-passkeys" ref={heading} tabIndex={-1}>
        Passkeys
      </h3>
      <p role="status" className="account-notice">
        {news}
      </p>
      <p>
        {supported
          ? "Med en passkey loggar du in med fingeravtryck, ansikte eller skärmlås i stället för en mejlad kod."
          : "Den här webbläsaren har inte stöd för passkeys, men du kan ta bort dem som finns."}
      </p>
      {passkeys.length > 0 && (
        <ul className="account-list" aria-label="Kontots passkeys">
          {passkeys.map((passkey) => (
            <li key={passkey.id}>
              <p>
                Tillagd {dateAndTime.format(passkey.createdAt)}
                <span className="account-note">
                  {passkey.lastUsedAt === null
                    ? "Inte använd än"
                    : `Senast använd ${dateAndTime.format(passkey.lastUsedAt)}`}
                </span>
              </p>
              <button
                type="button"
                className="account-secondary"
                aria-label={`Ta bort passkeyn tillagd ${dateAndTime.format(passkey.createdAt)}`}
                onClick={() => {
                  setNews("");
                  setRemoving(passkey);
                }}
              >
                Ta bort
              </button>
            </li>
          ))}
        </ul>
      )}
      {supported && addButton}
      {!dialog && problem}
      {dialog && (
        <AddPasskeyDialog onClose={() => setDialog(undefined)}>
          {dialog === "confirm" ? (
            <>
              <h2>Bekräfta att det är du</h2>
              <ConfirmLogin
                fetch={fetch}
                clock={clock}
                account={account}
                hasPasskey={passkeys.length > 0}
                submitLabel="Fortsätt"
                // Unless the dialog was closed while the code was being checked.
                onConfirmed={() => setDialog((open) => open && "add")}
              />
            </>
          ) : (
            <>
              <h2>Lägg till passkey</h2>
              <p>Tack, nu kan du lägga till en passkey på den här enheten.</p>
              {addButton}
              {problem}
            </>
          )}
        </AddPasskeyDialog>
      )}
      {removing && (
        <ConfirmDialog
          heading="Ta bort passkeyn?"
          confirmLabel="Ta bort passkey"
          onConfirm={() => remove(removing)}
          onClose={() => setRemoving(undefined)}
        >
          <p>
            Du kan inte logga in med den längre. Den kan finnas kvar på enheten eller i din
            lösenordshanterare tills du tar bort den där också.
          </p>
          {passkeys.length === 1 && (
            <p>
              <strong>Det är kontots enda passkey.</strong> Sedan loggar du in med en kod till din
              mejladress, så se till att du kommer åt den.
            </p>
          )}
        </ConfirmDialog>
      )}
    </section>
  );
}

function AddPasskeyDialog({
  onClose,
  children,
}: {
  onClose: () => void;
  children: React.ReactNode;
}) {
  useReturnFocus();
  return (
    <Modal label="Lägg till passkey" className="account-dialog" onClose={onClose}>
      {children}
    </Modal>
  );
}
