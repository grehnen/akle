import { type ComponentProps, useState } from "react";
import { changeEmail } from "../../accounts/accountClient";
import { passkeysSupported } from "../../accounts/passkeys";
import type { AccountDevice } from "../../accounts/signIn";
import type { AccountName } from "../../api/accountContract";
import type { Clock } from "../../engine/clock";
import { Modal } from "../Modal";
import { type AwaitedCode, CodeForm } from "./CodeForm";
import { ConfirmLogin } from "./ConfirmLogin";
import { EmailForm } from "./EmailForm";
import { useReturnFocus } from "./focus";
import { EMAIL_TAKEN, EMAIL_UNCHANGED, type FieldError } from "./messages";
import { Setting } from "./Setting";

/** Changing the address login codes go to. It can't be shown: the server has only its hash. */
export function EmailSection({
  otherSessions,
  ...props
}: { otherSessions: number } & Omit<
  ComponentProps<typeof ChangeEmailDialog>,
  "onChanged" | "onClose"
>) {
  const [changing, setChanging] = useState(false);
  const [changed, setChanged] = useState(false);
  return (
    <Setting
      id="account-email"
      name="Mejladress"
      note="Dit dina inloggningskoder skickas"
      button={
        <button
          type="button"
          className="account-secondary"
          aria-label="Ändra mejladress"
          onClick={() => {
            setChanged(false);
            setChanging(true);
          }}
        >
          Ändra
        </button>
      }
    >
      <p role="status" className="account-notice">
        {changed && "Mejladressen är bytt. Logga in med den nya nästa gång."}
        {changed &&
          otherSessions > 0 &&
          " Dina andra enheter är fortfarande inloggade. Du kan logga ut dem under Enheter."}
      </p>
      {changing && (
        <ChangeEmailDialog
          {...props}
          onChanged={() => setChanged(true)}
          onClose={() => setChanging(false)}
        />
      )}
    </Setting>
  );
}

type Step =
  /** `tooLate`: it was confirmed, but too long ago once the new address's code was given. */
  | { kind: "confirm"; tooLate?: true }
  | { kind: "address"; error?: FieldError }
  | { kind: "code"; code: AwaitedCode };

/**
 * Always confirms who is there first, even just after a login: the time that lasts then starts
 * afresh, and is rarely up before the new address's code has come.
 */
export function ChangeEmailDialog({
  device: { fetch },
  account,
  hasPasskey,
  clock,
  onChanged,
  onSessionOver,
  onClose,
}: {
  device: AccountDevice;
  account: AccountName;
  hasPasskey: boolean;
  clock: Clock;
  onChanged: () => void;
  onSessionOver: () => void;
  onClose: () => void;
}) {
  const [step, setStep] = useState<Step>({ kind: "confirm" });
  /** The new address as last typed. */
  const [email, setEmail] = useState<string>();
  useReturnFocus();

  function content() {
    switch (step.kind) {
      case "confirm":
        return (
          <>
            <h2>Bekräfta att det är du</h2>
            {step.tooLate && (
              <p role="alert" className="account-error">
                Det tog för lång tid, så mejladressen är inte bytt. Bekräfta igen att det är du.
              </p>
            )}
            {!(hasPasskey && passkeysSupported()) && (
              <p>Du behöver komma åt din nuvarande mejladress för att byta den.</p>
            )}
            <ConfirmLogin
              fetch={fetch}
              clock={clock}
              account={account}
              hasPasskey={hasPasskey}
              submitLabel="Fortsätt"
              onConfirmed={() => setStep({ kind: "address" })}
            />
          </>
        );
      case "address":
        return (
          <>
            <h2>Ny mejladress</h2>
            <p>Vi mejlar en kod till den nya adressen.</p>
            <EmailForm
              fetch={fetch}
              label="Ny mejladress"
              focusOnOpen
              initialEmail={email}
              initialError={step.error}
              onSent={(sent) => {
                setEmail(sent.email);
                setStep({ kind: "code", code: { ...sent, since: clock() } });
              }}
            />
          </>
        );
      case "code":
        return (
          <>
            <h2>Ny mejladress</h2>
            <CodeForm
              fetch={fetch}
              clock={clock}
              code={step.code}
              checkCode={(login) => changeEmail(fetch, account.id, login)}
              purpose="byta mejladress"
              submitLabel="Byt mejladress"
              changeAddressLabel="Skriv en annan adress"
              focusOnOpen
              onVerified={({ changed }) => {
                if (!changed) {
                  setStep({ kind: "address", error: EMAIL_UNCHANGED });
                  return;
                }
                onClose();
                onChanged();
              }}
              onRefused={(failure) => {
                if (failure.kind === "signed-out") onSessionOver();
                else if (failure.kind !== "refused") return false;
                else if (failure.status === 403) setStep({ kind: "confirm", tooLate: true });
                else if (failure.status === 409) setStep({ kind: "address", error: EMAIL_TAKEN });
                else return false;
                return true;
              }}
              onResent={(code) => setStep({ kind: "code", code })}
              onChangeAddress={() => setStep({ kind: "address" })}
            />
          </>
        );
    }
  }

  return (
    <Modal label="Byt mejladress" className="account-dialog" onClose={onClose}>
      {content()}
    </Modal>
  );
}
