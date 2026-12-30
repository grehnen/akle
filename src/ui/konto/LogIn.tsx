import type { ReactNode } from "react";
import { passkeysSupported } from "../../accounts/passkeys";
import type { AccountName } from "../../api/accountContract";
import type { ApiFetch } from "../../globalStats/apiClient";
import { EmailForm, type SentCode } from "./EmailForm";
import { PasskeyLoginButton } from "./PasskeyLoginButton";
import { StepHeading } from "./StepHeading";

/**
 * Logging in, by passkey first of all, or by email, which is also how an account is made. `endedAccount` is the username of the account
 * the device still has though its session is over. `children` offer to go on without an account.
 */
export function LogIn({
  fetch,
  endedAccount,
  initialEmail,
  onSent,
  onLoggedIn,
  invite,
  children,
}: {
  fetch: ApiFetch;
  endedAccount: string | undefined;
  /** The address to change, when coming back to it from the code. */
  initialEmail?: string;
  onSent: (sent: SentCode) => void;
  /** A passkey logged the browser in, with no code needed. */
  onLoggedIn: (account: AccountName) => void;
  /** The invite link the player came by, if any. */
  invite?: ReactNode;
  children?: ReactNode;
}) {
  const offersPasskey = passkeysSupported();
  return (
    <>
      <StepHeading>
        {endedAccount === undefined ? "Logga in eller skapa konto" : "Du är utloggad"}
      </StepHeading>
      {invite}
      <p className="account-lead">
        {endedAccount === undefined ? (
          "Synka din statistik mellan enheter och jämför dig med vänner."
        ) : (
          <>
            Logga in på <strong>{endedAccount}</strong> igen för att fortsätta synka.
          </>
        )}
      </p>
      <div className="account-ways-on">
        {offersPasskey && (
          <>
            <PasskeyLoginButton fetch={fetch} primary onLoggedIn={onLoggedIn}>
              Logga in med passkey
            </PasskeyLoginButton>
            <p className="account-or">eller</p>
          </>
        )}
        <EmailForm
          fetch={fetch}
          submitLabel="Fortsätt med mejl"
          secondary={offersPasskey}
          initialEmail={initialEmail}
          onSent={onSent}
        />
      </div>
      {children}
    </>
  );
}
