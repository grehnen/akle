import { describe, expect, test } from "bun:test";
import type { ReactNode } from "react";
import type { AccountResponse } from "../../api/accountContract";
import { globalStatsOver } from "../../globalStats/globalStats";
import { memoryStorage } from "../../progress/storage";
import { setUpAxe } from "../../testSupport/axe";
import { AccountPage } from "./AccountPage";
import { ChangeEmailDialog } from "./EmailSection";
import { CodeForm } from "./CodeForm";
import { ConfirmLogin } from "./ConfirmLogin";
import { Field } from "./Field";
import { LogIn } from "./LogIn";
import { MergeQuestion } from "./MergeQuestion";
import { OfferPasskey } from "./OfferPasskey";
import { SignedIn } from "./SignedIn";
import { SignUpForm } from "./SignUpForm";
import { StepHeading } from "./StepHeading";
import { WithoutAccount } from "./WithoutAccount";

const { seriousViolations } = await setUpAxe();

const nothing = () => {};
const fetch = async () => new Response(null, { status: 500 });
const clock = () => 0;
const storage = memoryStorage();
const device = { storage, ...globalStatsOver(storage, fetch) };
const account = {
  id: "acc-1",
  username: "Ada",
  createdAt: 0,
  passkeys: [],
  otherSessions: 2,
  profile: { statistics: "friends", recentTrips: "friends" } as const,
  acceptsFriendRequests: true,
};

const step = (heading: string, body: ReactNode) => (
  <>
    <StepHeading>{heading}</StepHeading>
    {body}
  </>
);

const codeForm = (since: number) => (
  <CodeForm
    fetch={fetch}
    clock={clock}
    code={{ loginId: "login", since, email: "ada@example.com" }}
    checkCode={async () => ({ kind: "network-error" })}
    submitLabel="Fortsätt"
    onVerified={nothing}
    onResent={nothing}
    onChangeAddress={nothing}
  />
);

const page = (open: boolean) => (
  <AccountPage
    open={open}
    tab="friends"
    device={device}
    session={memoryStorage()}
    clock={clock}
    loadOpenedTrip={async () => 56}
    saveFile={nothing}
  />
);

const signedIn = (shown: AccountResponse) => (
  <SignedIn
    tab="settings"
    device={device}
    account={shown}
    clock={clock}
    saveFile={nothing}
    onChanged={nothing}
    onLeft={nothing}
    onSessionOver={nothing}
  />
);

const states: Record<string, ReactNode> = {
  "accounts closed": page(false),
  loading: page(true),
  "signed out": (
    <LogIn fetch={fetch} endedAccount={undefined} onSent={nothing} onLoggedIn={nothing} />
  ),
  "signed out by the server": (
    <LogIn fetch={fetch} endedAccount="Ada" onSent={nothing} onLoggedIn={nothing}>
      <WithoutAccount device={device} setAside losing onContinued={nothing} onNowLosing={nothing} />
    </LogIn>
  ),
  "a code just sent": step("Skriv in koden", codeForm(0)),
  "a code that doesn't come": step("Skriv in koden", codeForm(-60_000)),
  "a refused field": step(
    "Skriv in koden",
    <Field label="Kod" hint="Åtta siffror" error={{ message: "Fel", valueRefused: true }} />,
  ),
  "a new account": step(
    "Skapa konto",
    <SignUpForm
      fetch={fetch}
      loginId="login"
      suggestedUsername={null}
      onCreated={nothing}
      onTooLate={nothing}
      onCancel={nothing}
    />,
  ),
  "the offer of a passkey": step(
    "Logga in snabbare nästa gång",
    <OfferPasskey
      fetch={fetch}
      account={account}
      onAdded={nothing}
      onSkipped={nothing}
      onTooLate={nothing}
      onSessionOver={nothing}
    />,
  ),
  "the merge question": step(
    "Slå ihop statistiken?",
    <MergeQuestion
      username="Bo"
      question={{ previousUsername: "Ada", statistics: true, unfinishedTrip: true }}
      busy={false}
      error="Det gick inte"
      onAnswer={nothing}
    />,
  ),
  "the merge question about a deleted account's unfinished trip": step(
    "Slå ihop statistiken?",
    <MergeQuestion
      username="Bo"
      question={{ previousUsername: null, statistics: false, unfinishedTrip: true }}
      busy={false}
      error={undefined}
      onAnswer={nothing}
    />,
  ),
  "the merge question about a deleted account's statistics": step(
    "Slå ihop statistiken?",
    <MergeQuestion
      username="Bo"
      question={{ previousUsername: null, statistics: true, unfinishedTrip: false }}
      busy={false}
      error={undefined}
      onAnswer={nothing}
    />,
  ),
  "signed in": signedIn(account),
  "the other levels of who sees what": signedIn({
    ...account,
    profile: { statistics: "nobody", recentTrips: "anyone" },
  }),
  "friend requests turned off": signedIn({ ...account, acceptsFriendRequests: false }),
  "the question about a profile": signedIn({ ...account, profile: null }),
  "confirming who is there": step(
    "Bekräfta att det är du",
    <ConfirmLogin
      fetch={fetch}
      clock={clock}
      account={account}
      hasPasskey={false}
      submitLabel="Radera kontot"
      onConfirmed={nothing}
    />,
  ),
  "changing the email address": step(
    "Konto",
    <ChangeEmailDialog
      device={device}
      account={account}
      hasPasskey={false}
      clock={clock}
      onChanged={nothing}
      onSessionOver={nothing}
      onClose={nothing}
    />,
  ),
};

describe("/konto has no serious accessibility faults", () => {
  test.each(Object.entries(states))("%s", async (_state, body) => {
    expect(await seriousViolations(<article className="account-page">{body}</article>)).toEqual([]);
  });
});
