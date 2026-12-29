import type { ReactNode } from "react";
import { passkeysSupported } from "../../accounts/passkeys";
import type { AccountName } from "../../api/accountContract";
import type { ApiFetch } from "../../globalStats/apiClient";
import { EmailForm, type SentCode } from "./EmailForm";
import { LoginCookieNote } from "./LoginCookieNote";
import { PasskeyLoginButton } from "./PasskeyLoginButton";
import { StepHeading } from "./StepHeading";

/**
 * Logging in, which is also how an account is made. `endedAccount` is the username of the account
 * the device still has though its session is over. `children` offer to go on without an account.
 */
export function LogIn({
  fetch,
  endedAccount,
  onSent,
  onLoggedIn,
  invite,
  children,
}: {
  fetch: ApiFetch;
  endedAccount: string | undefined;
  onSent: (sent: SentCode) => void;
  /** A passkey logged the browser in, with no code needed. */
  onLoggedIn: (account: AccountName) => void;
  /** The invite link the player came by, if any. */
  invite?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <>
      <StepHeading>
        {endedAccount === undefined ? "Logga in eller skapa konto" : "Du är utloggad"}
      </StepHeading>
      {invite}
      {endedAccount === undefined ? (
        <p>
          Med ett konto följer din statistik och din svit med mellan dina enheter, och du kan
          jämföra dig med vänner på topplistorna. Du behöver inget konto för att spela.
        </p>
      ) : (
        <p>
          Logga in på <strong>{endedAccount}</strong> igen för att fortsätta synka.
        </p>
      )}
      <EmailForm fetch={fetch} onSent={onSent}>
        <p>
          Vi mejlar en engångskod. Finns det inget konto med adressen skapar du ett i nästa steg.
          Det du har spelat klart på den här enheten läggs till i kontot. Har kontot redan ett
          resultat för samma resa gäller det.
        </p>
        <LoginCookieNote />
      </EmailForm>
      {passkeysSupported() && (
        <section className="account-section">
          <p>Har du lagt till en passkey på kontot behöver du ingen kod.</p>
          <PasskeyLoginButton fetch={fetch} onLoggedIn={onLoggedIn}>
            Logga in med passkey
          </PasskeyLoginButton>
        </section>
      )}
      {children}
    </>
  );
}
