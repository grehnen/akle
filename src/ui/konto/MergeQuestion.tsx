import { type ReactNode, useId } from "react";
import type { MergeAnswer, MergeQuestion as Question } from "../../accounts/signIn";

export type MergeChoice = MergeAnswer["how"] | "cancel";

/**
 * Asked when the device's statistics, or its unfinished daily trip, are from another account than
 * the one signing in. Merging moves the daily trips' history and the results not yet sent; what
 * the other account already has on the leaderboards stays there, under its name. The device may be
 * shared, so the choice that loses nothing comes first.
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
  return (
    <>
      <p className="account-lead">
        Enheten har {statistics ? "statistik" : "en påbörjad daglig resa"} från{" "}
        {previous || "ett konto som är raderat"}.
      </p>
      <div className="account-ways-on">
        <Choice
          name={statistics ? "Håll isär" : "Spara undan"}
          primary
          busy={busy}
          onChoose={answer("keep-apart")}
        >
          {statistics ? (
            <>
              Statistiken {unfinishedTrip && "och den påbörjade resan "}sparas undan och kommer
              tillbaka när du loggar ut.
            </>
          ) : (
            "Resan sparas undan och kommer tillbaka om du loggar ut samma dag."
          )}
        </Choice>
        <Choice
          name={statistics ? "Slå ihop" : "Spela vidare"}
          busy={busy}
          onChoose={answer("merge")}
        >
          {statistics ? (
            <>
              Resorna{unfinishedTrip && ", även den påbörjade,"} läggs till i {next}.{" "}
              {previous && <>Det som redan finns på topplistorna ligger kvar under {previous}. </>}
              <span className="account-error">Går inte att ångra.</span>
            </>
          ) : (
            <>Du spelar vidare på resan, och den räknas för {next}.</>
          )}
        </Choice>
        {error !== undefined && (
          <p role="alert" className="account-error">
            {error}
          </p>
        )}
        <button
          type="button"
          className="account-link-button"
          aria-disabled={busy}
          onClick={answer("cancel")}
        >
          Avbryt och logga ut
        </button>
      </div>
    </>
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
      <p id={id} className="account-note">
        {children}
      </p>
    </div>
  );
}
