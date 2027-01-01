import { useState } from "react";
import { verifyLoginCode } from "../../accounts/accountClient";
import { passkeysSupported } from "../../accounts/passkeys";
import type { AccountName } from "../../api/accountContract";
import type { Clock } from "../../engine/clock";
import type { ApiFetch } from "../../globalStats/apiClient";
import { type AwaitedCode, CodeForm } from "./CodeForm";
import { EmailForm } from "./EmailForm";
import { WRONG_ACCOUNT } from "./messages";
import { PasskeyLoginButton } from "./PasskeyLoginButton";

/**
 * _Bekräfta att det är du_, for what only a recent login may do: logs in to the same account again
 * by a passkey, when it has one, or an emailed code. For a dialog's body, under its heading.
 */
export function ConfirmLogin({
  fetch,
  clock,
  account,
  hasPasskey,
  submitLabel,
  onConfirmed,
}: {
  fetch: ApiFetch;
  clock: Clock;
  account: AccountName;
  /** Whether the account has a passkey to confirm with. */
  hasPasskey: boolean;
  /** What the code's button does, as `onConfirmed` goes straight on to it. */
  submitLabel: string;
  onConfirmed: () => void;
}) {
  const [code, setCode] = useState<AwaitedCode>();
  const [wrongAccount, setWrongAccount] = useState(false);
  const [addressToChange, setAddressToChange] = useState<string>();
  const offersPasskey = hasPasskey && passkeysSupported();
  if (!code) {
    return (
      <>
        {offersPasskey && (
          <>
            <p>Använd din passkey, eller en kod som vi mejlar.</p>
            <PasskeyLoginButton
              fetch={fetch}
              confirmAccount={account.id}
              focusOnOpen={!wrongAccount}
              onLoggedIn={onConfirmed}
            >
              Använd passkey
            </PasskeyLoginButton>
          </>
        )}
        <p>
          Skriv adressen du loggar in med på <strong>{account.username}</strong>, så mejlar vi en
          kod.
        </p>
        <EmailForm
          fetch={fetch}
          focusOnOpen={!offersPasskey}
          initialEmail={addressToChange}
          initialError={wrongAccount ? WRONG_ACCOUNT : undefined}
          onSent={({ loginId, email }) => setCode({ loginId, email, since: clock() })}
        />
      </>
    );
  }
  return (
    <CodeForm
      fetch={fetch}
      clock={clock}
      code={code}
      checkCode={(login) =>
        verifyLoginCode(fetch, undefined, { ...login, confirmAccount: account.id })
      }
      submitLabel={submitLabel}
      focusOnOpen
      onVerified={onConfirmed}
      onRefused={(failure) => {
        // The code was right, and is used up, but the address isn't the account's.
        if (failure.kind !== "refused" || failure.status !== 409) return false;
        setWrongAccount(true);
        setAddressToChange(undefined);
        setCode(undefined);
        return true;
      }}
      onResent={setCode}
      onChangeAddress={() => {
        setWrongAccount(false);
        setAddressToChange(code.email);
        setCode(undefined);
      }}
    />
  );
}
