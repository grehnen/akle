import { type ReactNode, useId } from "react";
import type { MergeAnswer, MergeQuestion as Question } from "../../accounts/signIn";

export type MergeChoice = MergeAnswer["how"] | "cancel";

/**
 * Asked when the device's statistics, or its unfinished daily trip, are from another account than
 * the one signing in. Merging
 * moves the daily trips' history and the results not yet sent; what the other account already has
 * on the leaderboards stays there, under its name.
 */
export function MergeQuestion({
  username,
  question: { previousUsername, statistics, unfinishedTrip },
  busy,
  error,
  onAnswer,
}: {
  username: string;
  question: Question;
  busy: boolean;
  error: string | undefined;
  onAnswer: (choice: MergeChoice) => void;
}) {
  const next = <strong>{username}</strong>;
  const previous = previousUsername !== null && <strong>{previousUsername}</strong>;
  const answer = (choice: MergeChoice) => () => !busy && onAnswer(choice);
  const failure = error !== undefined && (
    <p role="alert" className="account-error">
      {error}
    </p>
  );
  const cancel = (
    <Choice name="Avbryt" busy={busy} onChoose={answer("cancel")}>
      Du loggas ut igen, och {statistics ? "enhetens statistik är" : "resan är"} som förut.
    </Choice>
  );
  if (!statistics) {
    return (
      <div className="account-form">
        <p>
          Enheten hade {previous ? <>kontot {previous}</> : "ett konto som är raderat"} innan, och
          har en daglig resa som inte är färdigspelad. Vill du spela vidare på den som {next}?
        </p>
        <Choice name="Slå ihop" primary busy={busy} onChoose={answer("merge")}>
          Resan räknas för {next} när den är färdigspelad.
        </Choice>
        <Choice name="Håll isär" busy={busy} onChoose={answer("keep-apart")}>
          Resan sparas undan så länge du är inloggad som {next}. Loggar du ut samma dag kommer den
          tillbaka.
        </Choice>
        {cancel}
        {failure}
      </div>
    );
  }
  return (
    <div className="account-form">
      <p>
        Den här enheten har statistik från {previous || "ett konto som är raderat"}. Vill du lägga
        ihop den med {next}?
      </p>
      <Choice name="Slå ihop" primary busy={busy} onChoose={answer("merge")}>
        Dagliga resor du har spelat klart på enheten läggs till i statistiken för {next}. Har {next}{" "}
        redan spelat samma resa gäller det resultatet.{" "}
        {previous ? (
          <>
            Resultat som inte har skickats än, även från fria resor och resplaner, räknas för {next}
            . Resultat som redan räknats för {previous} ligger kvar på topplistorna under det
            namnet.
          </>
        ) : (
          <>
            Resultat från fria resor och resplaner på enheten räknas också för {next}, om de inte
            hör till ett annat konto.
          </>
        )}{" "}
        {unfinishedTrip && (
          <>Den dagliga resan som inte är färdigspelad räknas också för {next} när den är klar. </>
        )}
        Det går inte att ångra.
      </Choice>
      <Choice name="Håll isär" busy={busy} onChoose={answer("keep-apart")}>
        Enheten visar statistiken för {next} så länge du är inloggad. Enhetens egen statistik
        {unfinishedTrip && " och den dagliga resan"} sparas undan och kommer tillbaka när du loggar
        ut.
      </Choice>
      {cancel}
      {failure}
    </div>
  );
}

function Choice({
  name,
  primary = false,
  busy,
  onChoose,
  children,
}: {
  name: string;
  primary?: boolean;
  busy: boolean;
  onChoose: () => void;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <div className="account-choice">
      <button
        type="button"
        className={primary ? "account-primary" : "account-secondary"}
        aria-describedby={id}
        aria-disabled={busy}
        onClick={onChoose}
      >
        {name}
      </button>
      <p id={id}>{children}</p>
    </div>
  );
}
