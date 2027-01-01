import { useEffect, useEffectEvent, useRef, useState } from "react";
import { verifyLoginCode } from "../../accounts/accountClient";
import { isAnythingSetAside } from "../../accounts/setAsideDevice";
import {
  forgetPendingInvite,
  keepPendingInvite,
  readPendingInvite,
} from "../../accounts/pendingInvite";
import {
  forgetPendingLogin,
  keepPendingLogin,
  readPendingLogin,
} from "../../accounts/pendingLogin";
import { readSignedInAccount, storedSignIn } from "../../accounts/signedInAccount";
import {
  type AccountDevice,
  cancelSignIn,
  checkSession,
  completeSignIn,
  hasRefusedTrips,
  isSameQuestion,
  losesResults,
  type MergeAnswer,
  type MergeQuestion as Question,
  mergeQuestion,
} from "../../accounts/signIn";
import { passkeysSupported } from "../../accounts/passkeys";
import type { AccountName, AccountResponse } from "../../api/accountContract";
import type { Clock } from "../../engine/clock";
import { readPlayerId } from "../../globalStats/playerId";
import type { KeyValueStorage } from "../../progress/storage";
import type { SaveFile } from "../saveFile";
import { type AwaitedCode, CodeForm } from "./CodeForm";
import { InviteView } from "./InviteView";
import { LogIn } from "./LogIn";
import { MergeQuestion } from "./MergeQuestion";
import { OfferPasskey } from "./OfferPasskey";
import { type AccountTab, SignedIn } from "./SignedIn";
import { SignUpForm } from "./SignUpForm";
import { MovedOnContext, StepHeading } from "./StepHeading";
import { WithoutAccount } from "./WithoutAccount";
import "./AccountPage.css";

/** Where the page is. Whether a logged-out device still has an account is read from the device. */
type Step =
  | { kind: "loading" }
  | { kind: "unavailable" }
  | { kind: "log-in"; email?: string }
  | { kind: "code"; code: AwaitedCode }
  | { kind: "sign-up"; loginId: string; suggestedUsername: string | null }
  | { kind: "merge"; account: AccountName; question: Question; unreachable?: true }
  | { kind: "signing-in" }
  | { kind: "no-room"; account: AccountName; answer: MergeAnswer }
  | { kind: "offer-passkey"; account: AccountResponse }
  | { kind: "signed-in"; account: AccountResponse };

type AccountPageProps = {
  /** Whether accounts are open; closed, the page only says so. */
  open: boolean;
  /** Which of the account's tabs the address is for, once signed in. */
  tab: AccountTab;
  device: AccountDevice;
  /** Where a login under way is kept, so that it survives a reload. */
  session: KeyValueStorage;
  clock: Clock;
  /** The trip number of the day the page was opened; undefined when that can't be told. */
  loadOpenedTrip: () => Promise<number | undefined>;
  saveFile: SaveFile;
  /** The invite link's token, when the page was opened by one. */
  inviteToken?: string;
  /** The page has taken the token over, so the address bar can lose it. */
  onInviteTaken?: () => void;
};

/** The page at `/konto`: logging in, signing up, and the account once signed in. */
export function AccountPage({ open, ...props }: AccountPageProps) {
  return (
    <article className="account-page">
      {open ? (
        <OpenAccountPage {...props} />
      ) : (
        <>
          <h2>Konto</h2>
          <p>Konton är inte öppna än. Spelet fungerar precis som vanligt utan.</p>
        </>
      )}
    </article>
  );
}

function OpenAccountPage({
  tab,
  device,
  session,
  clock,
  loadOpenedTrip,
  saveFile,
  inviteToken,
  onInviteTaken,
}: Omit<AccountPageProps, "open">) {
  const { storage, fetch, accountSync } = device;
  const [step, setStep] = useState<Step>({ kind: "loading" });
  /** How many times the page has moved on from what it opened on; each step starts afresh. */
  const [moves, setMoves] = useState(0);
  /** What just happened, read out and shown above the step it led to. */
  const [notice, setNotice] = useState("");
  /** The invite link to answer, kept through a login and its reloads. */
  const [invite, setInvite] = useState(() => inviteToken ?? readPendingInvite(session));
  const [cancelling, setCancelling] = useState(false);
  const [cancelFailed, setCancelFailed] = useState(false);
  /** Counts the checks of the session, as only the latest one's answer matters. */
  const checks = useRef(0);
  const checking = useRef(false);
  /** Known once the first check is done, so before any question. */
  const openedTrip = useRef<number>(undefined);
  /** Whether an emailed code logged the player in here, until the account is shown. */
  const loggedInByEmail = useRef(false);
  /** Which sign-in the device had when the step was shown, to tell when another tab changes it. */
  const signInShown = useRef<string | null>(null);
  const questionFor = (account: AccountName) => mergeQuestion(storage, account, openedTrip.current);

  const moveOn = (next: Step | ((now: Step) => Step), news = "") => {
    signInShown.current = storedSignIn(storage);
    setMoves((count) => count + 1);
    setCancelFailed(false);
    setNotice(news);
    setStep(next);
  };

  /** Finds the step that the browser's session and the device say. */
  const check = async (show: (next: Step) => void, news?: string) => {
    const thisCheck = ++checks.current;
    checking.current = true;
    const [found, trip] = await Promise.all([
      checkSession(device),
      openedTrip.current ?? loadOpenedTrip(),
    ]);
    openedTrip.current = trip;
    if (thisCheck !== checks.current) return;
    checking.current = false;
    signInShown.current = storedSignIn(storage);
    switch (found.kind) {
      case "signed-in":
        forgetPendingLogin(session);
        show(signedInStep(found.account));
        return;
      case "unfinished":
        forgetPendingLogin(session);
        await enter(found.account, news);
        return;
      case "unavailable":
        show({ kind: "unavailable" });
        return;
      case "ended":
      case "signed-out":
        show(pendingStep());
    }
  };

  /** The login under way, such as after a reload, or else the start of one. */
  function pendingStep(): Step {
    const pending = readPendingLogin(session, clock());
    if (pending?.step === "code") return { kind: "code", code: pending };
    return pending ? { ...pending, kind: "sign-up" } : { kind: "log-in" };
  }

  /** The account, or first the offer of a passkey after a login by email. */
  function signedInStep(account: AccountResponse): Step {
    const offersPasskey =
      loggedInByEmail.current && passkeysSupported() && account.passkeys.length === 0;
    loggedInByEmail.current = false;
    return { kind: offersPasskey ? "offer-passkey" : "signed-in", account };
  }

  const checkAgain = (news?: string) => check((next) => moveOn(next, news), news);

  /** The browser has the account's session: signs the device in too, asking first if need be. */
  const enter = async (account: AccountName, news?: string) => {
    const question = questionFor(account);
    if (question) moveOn({ kind: "merge", account, question }, news);
    else await finishSignIn(account, { how: "merge", question });
  };

  const finishSignIn = async (account: AccountName, answer: MergeAnswer) => {
    moveOn({ kind: "signing-in" });
    const outcome = await completeSignIn(device, account, {
      ...answer,
      openedTrip: openedTrip.current,
    });
    const { question } = answer;
    if (outcome === "signed-in") await checkAgain();
    else if (outcome === "ask-again") await checkAgain("Inloggningen har ändrats i en annan flik.");
    else if (outcome === "unreachable" && question) {
      moveOn({ kind: "merge", account, question, unreachable: true });
    } else moveOn({ kind: "no-room", account, answer });
  };

  const cancel = async (account: AccountName) => {
    if (cancelling) return;
    setCancelFailed(false);
    setCancelling(true);
    const cancelled = await cancelSignIn(device, account);
    setCancelling(false);
    if (cancelled) await checkAgain("Inloggningen är avbruten.");
    else setCancelFailed(true);
  };
  const cancelError = cancelFailed ? "Det gick inte att avbryta just nu. Försök igen." : undefined;

  const startOver = (news?: string) => {
    forgetPendingLogin(session);
    moveOn({ kind: "log-in" }, news);
  };

  const awaitCode = (code: AwaitedCode) => {
    keepPendingLogin(session, { step: "code", loginId: code.loginId, since: code.since });
    return { kind: "code", code } as const;
  };

  const open = useEffectEvent(() => {
    if (inviteToken !== undefined) {
      keepPendingInvite(session, inviteToken);
      onInviteTaken?.();
    }
    void check(setStep);
  });
  useEffect(() => open(), []);

  // A sync here, or another tab, may have found the session over, or signed the device in or out.
  const deviceChanged = useEffectEvent(() => {
    const onDevice = readSignedInAccount(storage);
    const outOfDate =
      step.kind === "signed-in" || step.kind === "offer-passkey"
        ? onDevice?.id !== step.account.id || accountSync.signedOut()
        : step.kind === "log-in"
          ? onDevice !== undefined && storedSignIn(storage) !== signInShown.current
          : step.kind === "merge" && !isSameQuestion(questionFor(step.account), step.question);
    if (outOfDate && !checking.current) void checkAgain();
  });
  useEffect(
    () =>
      // Later, so that a change made on this page has moved it on by then.
      accountSync.subscribe(() => setTimeout(deviceChanged, 0)),
    [accountSync],
  );

  const inviteFor = (account?: AccountName) => {
    if (invite === undefined) return undefined;
    const answered = (news: string) => {
      forgetPendingInvite(session);
      setInvite(undefined);
      // The same step afresh, so that the friends shown are the new ones too.
      moveOn((now) => now, news);
    };
    return (
      <InviteView
        fetch={fetch}
        token={invite}
        account={account}
        onAccepted={(username) => answered(`Du och ${username} är vänner.`)}
        onPutAway={(answerable) =>
          answered(answerable ? "Du kan öppna vänlänken igen om du ändrar dig." : "")
        }
        onSessionOver={() => void checkAgain()}
      />
    );
  };

  const setAside = isAnythingSetAside(storage);
  const onDevice = readSignedInAccount(storage);
  const endedAccount = onDevice?.username;
  const withoutAccount = (onDevice !== undefined || setAside) && (
    <WithoutAccount
      device={device}
      setAside={setAside}
      losing={
        !onDevice?.deleted && (losesResults(device) || (setAside && hasRefusedTrips(storage)))
      }
      onNowLosing={() => void checkAgain()}
      onContinued={() =>
        void checkAgain(
          // What was set aside may be another account's, whose session is over.
          readSignedInAccount(storage)
            ? "Enheten visar sin egen statistik igen."
            : "Du spelar nu utan konto.",
        )
      }
    />
  );

  function content() {
    switch (step.kind) {
      case "loading":
        return <p role="status">Laddar…</p>;
      case "unavailable":
        return (
          <>
            <StepHeading>Konto</StepHeading>
            <p>Kontot kan inte visas just nu.</p>
            <button type="button" onClick={() => void checkAgain()}>
              Försök igen
            </button>
          </>
        );
      case "log-in":
        if (onDevice?.deleted) {
          return (
            <>
              <StepHeading>Kontot är raderat</StepHeading>
              <p>
                Webbläsaren hade inte plats för att ta bort kontot från den här enheten också.
                Frigör utrymme och välj <em>Fortsätt utan konto</em>.
              </p>
              {withoutAccount}
            </>
          );
        }
        return (
          <LogIn
            fetch={fetch}
            endedAccount={endedAccount}
            initialEmail={step.email}
            onSent={({ loginId, email }) => moveOn(awaitCode({ loginId, email, since: clock() }))}
            onLoggedIn={(account) => {
              forgetPendingLogin(session);
              loggedInByEmail.current = false;
              void enter(account);
            }}
            invite={inviteFor()}
          >
            {withoutAccount}
          </LogIn>
        );
      case "code":
        return (
          <>
            <StepHeading>Skriv in koden</StepHeading>
            <div className="account-ways-on">
              <CodeForm
                fetch={fetch}
                clock={clock}
                code={step.code}
                // With the device's own ID, whose Smeknamn a new account may take over.
                checkCode={(login) => verifyLoginCode(fetch, readPlayerId(storage), login)}
                submitLabel="Fortsätt"
                onVerified={(answer) => {
                  if (answer.kind === "signed-in") {
                    forgetPendingLogin(session);
                    loggedInByEmail.current = true;
                    void enter(answer.account);
                    return;
                  }
                  const { loginId } = step.code;
                  const { suggestedUsername } = answer;
                  keepPendingLogin(session, {
                    step: "sign-up",
                    loginId,
                    suggestedUsername,
                    since: clock(),
                  });
                  moveOn({ kind: "sign-up", loginId, suggestedUsername });
                }}
                // The same step, with a new code: nothing to move on to.
                onResent={(code) => setStep(awaitCode(code))}
                onChangeAddress={() => {
                  forgetPendingLogin(session);
                  moveOn({ kind: "log-in", email: step.code.email });
                }}
              />
            </div>
          </>
        );
      case "sign-up":
        return (
          <>
            <StepHeading>Skapa konto</StepHeading>
            <SignUpForm
              fetch={fetch}
              loginId={step.loginId}
              suggestedUsername={step.suggestedUsername}
              onCreated={(account) => {
                forgetPendingLogin(session);
                loggedInByEmail.current = true;
                void enter(account);
              }}
              onTooLate={() =>
                startOver("Koden gäller inte längre. Skicka en ny för att fortsätta.")
              }
              onCancel={() => startOver()}
            />
          </>
        );
      case "merge":
        return (
          <>
            <StepHeading>
              {step.question.statistics ? "Slå ihop statistiken?" : "Spela vidare på resan?"}
            </StepHeading>
            <MergeQuestion
              username={step.account.username}
              question={step.question}
              busy={cancelling}
              error={
                cancelError ??
                (step.unreachable && "Det gick inte att logga in just nu. Försök igen.")
              }
              onAnswer={(choice) =>
                void (choice === "cancel"
                  ? cancel(step.account)
                  : finishSignIn(step.account, { how: choice, question: step.question }))
              }
            />
          </>
        );
      case "signing-in":
        return <p role="status">Loggar in…</p>;
      case "no-room":
        return (
          <>
            <StepHeading>Webbläsaren har inte plats</StepHeading>
            <p>
              Kontot får inte plats i webbläsarens lagring, så du är inte inloggad än. Inget på
              enheten har ändrats. Frigör utrymme och försök igen.
            </p>
            <div className="account-actions">
              <button
                type="button"
                className="account-primary"
                onClick={() => !cancelling && void finishSignIn(step.account, step.answer)}
              >
                Försök igen
              </button>
              <button
                type="button"
                className="account-secondary"
                aria-disabled={cancelling}
                onClick={() => void cancel(step.account)}
              >
                Avbryt
              </button>
            </div>
            {cancelError !== undefined && (
              <p role="alert" className="account-error">
                {cancelError}
              </p>
            )}
          </>
        );
      case "offer-passkey": {
        const { account } = step;
        const showAccount = (news?: string) => moveOn({ kind: "signed-in", account }, news);
        return (
          <>
            <StepHeading>Logga in snabbare nästa gång</StepHeading>
            <OfferPasskey
              fetch={fetch}
              account={account}
              onAdded={() => void checkAgain("Passkeyn är tillagd.")}
              onSkipped={() => showAccount()}
              onTooLate={() =>
                showAccount(
                  "Det har gått en stund sedan du loggade in. Du kan lägga till en passkey under Inställningar i stället.",
                )
              }
              onSessionOver={() => void checkAgain()}
            />
          </>
        );
      }
      case "signed-in":
        return (
          <SignedIn
            tab={tab}
            device={device}
            account={step.account}
            clock={clock}
            saveFile={saveFile}
            invite={inviteFor(step.account)}
            onChanged={(change, news) => {
              setStep((now) =>
                now.kind === "signed-in" && now.account.id === step.account.id
                  ? { ...now, account: change(now.account) }
                  : now,
              );
              setNotice(news);
            }}
            onLeft={(news) => void checkAgain(news)}
            onSessionOver={() => void checkAgain()}
          />
        );
    }
  }

  return (
    <MovedOnContext value={moves > 0}>
      <p role="status" className="account-notice">
        {notice}
      </p>
      <div key={moves} className="account-step">
        {content()}
      </div>
    </MovedOnContext>
  );
}
