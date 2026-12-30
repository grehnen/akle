/*
 * PROTOTYPE, never to be merged. Three layouts of the login screen, switchable with `?variant=A|B|C`
 * on the existing /konto page. Question: which one leads players to passkeys, still lets a new
 * player in, and looks like an ordinary login page?
 */
import { type FormEvent, type ReactNode, useEffect, useEffectEvent, useState } from "react";
import {
  askForLoginCode,
  logInWithPasskey,
  passkeyLoginOptions,
} from "../../accounts/accountClient";
import { passkeysSupported } from "../../accounts/passkeys";
import type { AccountName } from "../../api/accountContract";
import type { ApiFetch } from "../../globalStats/apiClient";
import type { SentCode } from "./EmailForm";
import { Field, useFieldError } from "./Field";
import { codeRequestError, NO_ADDRESS } from "./messages";
import { PasskeyLoginButton } from "./PasskeyLoginButton";
import { StepHeading } from "./StepHeading";
import "./LogIn.prototype.css";

type Props = {
  fetch: ApiFetch;
  endedAccount: string | undefined;
  onSent: (sent: SentCode) => void;
  onLoggedIn: (account: AccountName) => void;
  invite?: ReactNode;
  children?: ReactNode;
};

const VARIANTS = {
  A: { name: "Passkey överst", Layout: VariantA },
  B: { name: "Mejl överst", Layout: VariantB },
  C: { name: "Två knappar", Layout: VariantC },
};
type VariantKey = keyof typeof VARIANTS;
const KEYS = Object.keys(VARIANTS) as VariantKey[];

const variantInUrl = (): VariantKey => {
  const asked = new URLSearchParams(location.search).get("variant")?.toUpperCase();
  return KEYS.find((key) => key === asked) ?? "A";
};

export function LogInPrototype(props: Props) {
  const [variant, setVariant] = useState(variantInUrl);
  const show = (next: VariantKey) => {
    const url = new URL(location.href);
    url.searchParams.set("variant", next);
    history.replaceState(history.state, "", url);
    setVariant(next);
  };
  const { Layout } = VARIANTS[variant];
  return (
    <>
      <Layout key={variant} {...props} />
      <Switcher current={variant} onShow={show} />
    </>
  );
}

/** Passkey first as the one yellow button, email below as the way in for everyone else. */
function VariantA({ fetch, endedAccount, onSent, onLoggedIn, invite, children }: Props) {
  return (
    <>
      <Intro endedAccount={endedAccount} invite={invite} />
      <div className="login-proto">
        {passkeysSupported() && (
          <>
            <div className="login-proto-lead">
              <Passkey fetch={fetch} onLoggedIn={onLoggedIn} />
            </div>
            <Or />
          </>
        )}
        <Email fetch={fetch} onSent={onSent} label="Fortsätt med mejl" look="account-secondary" />
      </div>
      {children}
    </>
  );
}

/** The most familiar form. A saved passkey turns up as a suggestion in the email field. */
function VariantB({ fetch, endedAccount, onSent, onLoggedIn, invite, children }: Props) {
  usePasskeyAutofill(fetch, onLoggedIn);
  return (
    <>
      <Intro endedAccount={endedAccount} invite={invite} />
      <div className="login-proto">
        <Email fetch={fetch} onSent={onSent} label="Fortsätt" look="account-primary" autofill />
        {passkeysSupported() && (
          <>
            <Or />
            <Passkey fetch={fetch} onLoggedIn={onLoggedIn} />
          </>
        )}
      </div>
      {children}
    </>
  );
}

/** Only the choice of how, then only what that choice needs. */
function VariantC({ fetch, endedAccount, onSent, onLoggedIn, invite, children }: Props) {
  const [byEmail, setByEmail] = useState(!passkeysSupported());
  return (
    <>
      <Intro endedAccount={endedAccount} invite={invite} />
      <div className="login-proto">
        {byEmail ? (
          <>
            <Email fetch={fetch} onSent={onSent} label="Fortsätt" look="account-primary" focus />
            {passkeysSupported() && (
              <button type="button" className="login-proto-link" onClick={() => setByEmail(false)}>
                Tillbaka
              </button>
            )}
          </>
        ) : (
          <>
            <div className="login-proto-lead">
              <Passkey fetch={fetch} onLoggedIn={onLoggedIn} />
            </div>
            <button type="button" className="account-secondary" onClick={() => setByEmail(true)}>
              Fortsätt med mejl
            </button>
            {endedAccount === undefined && (
              <p className="account-note login-proto-centred">Ny på Åkle? Välj mejl.</p>
            )}
          </>
        )}
      </div>
      {children}
    </>
  );
}

function Intro({ endedAccount, invite }: { endedAccount: string | undefined; invite: ReactNode }) {
  return (
    <>
      <StepHeading>
        {endedAccount === undefined ? "Logga in eller skapa konto" : "Du är utloggad"}
      </StepHeading>
      {invite}
      <p className="login-proto-centred">
        {endedAccount === undefined ? (
          "Synka din statistik mellan enheter och jämför dig med vänner."
        ) : (
          <>
            Logga in på <strong>{endedAccount}</strong> igen för att fortsätta synka.
          </>
        )}
      </p>
    </>
  );
}

const Or = () => <p className="login-proto-or">eller</p>;

const Passkey = ({ fetch, onLoggedIn }: Pick<Props, "fetch" | "onLoggedIn">) => (
  <PasskeyLoginButton fetch={fetch} onLoggedIn={onLoggedIn}>
    <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="currentColor">
      <circle cx="9" cy="7" r="4" />
      <path d="M1.5 20c0-4.1 3.2-7 7.5-7 1.7 0 3.2.4 4.4 1.2a5 5 0 0 0 1.6 3.5V20z" />
      <path
        fillRule="evenodd"
        d="M18.5 9a4 4 0 0 0-1.5 7.7V22l1.5 1.5 2.3-2.3-1.4-1.5 1.4-1.4-.9-1.5A4 4 0 0 0 18.500 9zm0 2.200a1.200 1.200 0 1 1 0 2.400 1.200 1.200 0 0 1 0-2.400z"
      />
    </svg>
    Logga in med passkey
  </PasskeyLoginButton>
);

function Email({
  fetch,
  onSent,
  label,
  look,
  focus,
  autofill,
}: Pick<Props, "fetch" | "onSent"> & {
  label: string;
  look: "account-primary" | "account-secondary";
  focus?: boolean;
  autofill?: boolean;
}) {
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const { error, setError, clearError } = useFieldError();
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const address = email.trim();
    if (busy) return;
    clearError();
    if (address === "") return setError({ ...NO_ADDRESS });
    setBusy(true);
    const reply = await askForLoginCode(fetch, address);
    setBusy(false);
    if (reply.kind === "ok") onSent({ loginId: reply.value.loginId, email: address });
    else setError({ ...codeRequestError(reply) });
  };
  return (
    <form className="account-form" noValidate aria-busy={busy} onSubmit={submit}>
      <Field
        label="Mejladress"
        type="email"
        name="email"
        autoComplete={autofill ? "email webauthn" : "email"}
        autoFocus={focus}
        value={email}
        readOnly={busy}
        error={error}
        onChange={(event) => {
          setEmail(event.target.value);
          clearError();
        }}
      />
      <button type="submit" className={look} aria-disabled={busy}>
        {label}
      </button>
    </form>
  );
}

/** Has the browser suggest saved passkeys in the email field. Silent when it can't. */
function usePasskeyAutofill(fetch: ApiFetch, onLoggedIn: (account: AccountName) => void) {
  const loggedIn = useEffectEvent(onLoggedIn);
  useEffect(() => {
    let left = false;
    let cancel = () => {};
    void (async () => {
      const { browserSupportsWebAuthnAutofill, startAuthentication, WebAuthnAbortService } =
        await import("@simplewebauthn/browser");
      if (left || !(await browserSupportsWebAuthnAutofill())) return;
      const options = await passkeyLoginOptions(fetch);
      if (left || options.kind !== "ok") return;
      cancel = () => WebAuthnAbortService.cancelCeremony();
      try {
        const response = await startAuthentication({
          optionsJSON: options.value as Parameters<typeof startAuthentication>[0]["optionsJSON"],
          useBrowserAutofill: true,
        });
        const reply = await logInWithPasskey(fetch, { response });
        if (!left && reply.kind === "ok") loggedIn(reply.value.account);
      } catch {
        // Aborted by the button, or nothing was picked.
      }
    })();
    return () => {
      left = true;
      cancel();
    };
  }, [fetch]);
}

function Switcher({
  current,
  onShow,
}: {
  current: VariantKey;
  onShow: (next: VariantKey) => void;
}) {
  const step = (by: number) =>
    onShow(KEYS[(KEYS.indexOf(current) + by + KEYS.length) % KEYS.length]!);
  const pressed = useEffectEvent((event: KeyboardEvent) => {
    if ((event.target as Element).closest?.("input, textarea, [contenteditable]")) return;
    if (event.key === "ArrowLeft") step(-1);
    if (event.key === "ArrowRight") step(1);
  });
  useEffect(() => {
    const listener = (event: KeyboardEvent) => pressed(event);
    addEventListener("keydown", listener);
    return () => removeEventListener("keydown", listener);
  }, []);
  return (
    <div className="login-proto-switcher">
      <button type="button" aria-label="Föregående variant" onClick={() => step(-1)}>
        ←
      </button>
      <span>
        {current} ({VARIANTS[current].name})
      </span>
      <button type="button" aria-label="Nästa variant" onClick={() => step(1)}>
        →
      </button>
    </div>
  );
}
