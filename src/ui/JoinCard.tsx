import { useId, useState } from "react";
import type { DailyPool } from "../api/contract";
import { isLoss } from "../api/dailyOutcome";
import { AppLink } from "./AppLink";
import { PoolChart } from "./PoolChart";
import { PRIVACY_PATH } from "./PrivacyNotice";
import "./JoinCard.css";
import "./Leaderboard.css";

type Shows = "Global statistik" | "Topplistan";

/**
 * The _Gå med_ card, standing in for what a joined player sees (Global statistik, a Topplista)
 * until they join. A faint, made-up teaser of that view heads it. _Inte nu_ only folds the card
 * away for now: nothing is kept, so the card is back in every result view until the player joins.
 * The folded card's _Gå med_ only unfolds it: joining happens only where the disclosure text and
 * the privacy link are in view.
 */
export function JoinCard({
  shows,
  onJoin,
}: {
  /** What joining shows, as the folded card names it; it also picks the teaser. */
  shows: Shows;
  onJoin: () => void;
}) {
  const [later, setLater] = useState(false);
  const headingId = useId();
  if (later) {
    return (
      <p className="join-later">
        {shows} visas när du går med.{" "}
        <button type="button" className="join-later-button" onClick={() => setLater(false)}>
          Gå med
        </button>
      </p>
    );
  }
  return (
    <section className="join-card" aria-labelledby={headingId}>
      <JoinTeaser shows={shows} />
      <h3 id={headingId}>Jämför dig med alla</h3>
      <p>
        Gå med i Åkles globala statistik för att se hur andra spelade. Dina resultat skickas
        pseudonymiserade till Åkles server.{" "}
        <AppLink href={PRIVACY_PATH}>Så hanteras din data</AppLink>
      </p>
      <div className="join-actions">
        <button type="button" className="join-button" onClick={onJoin}>
          Gå med
        </button>
        <button type="button" className="join-not-now" onClick={() => setLater(true)}>
          Inte nu
        </button>
      </div>
    </section>
  );
}

/**
 * A decorative preview of what joining shows, drawn from made-up numbers: hidden from assistive
 * tech, inert, grey and faded, and labelled _Exempel_ so it's never taken for real or broken data.
 */
function JoinTeaser({ shows }: { shows: Shows }) {
  return (
    <div className="join-teaser" aria-hidden="true" inert>
      <div className="join-teaser-art">
        {shows === "Topplistan" ? (
          <SampleBoard />
        ) : (
          <PoolChart pool={SAMPLE_POOL} current={undefined} label="Exempel" />
        )}
      </div>
      <span className="join-teaser-label">Exempel</span>
    </div>
  );
}

/** A plausible daily pool's shape, for the Global statistik teaser. */
const SAMPLE_POOL: DailyPool = (() => {
  const shape = [
    ["Perfekt", 140, 0],
    ["+0", 310, 40],
    ["+1", 460, 90],
    ["+2", 400, 110],
    ["+3", 260, 80],
    ["+4", 160, 60],
    ["+5", 90, 40],
    ["+6", 50, 20],
    ["+7", 25, 10],
    ["+8", 12, 6],
    ["1 ifrån", 80, 30],
    ["2 ifrån", 50, 20],
    ["3+ ifrån", 70, 25],
  ] as const;
  const rows = shape.map(([outcome, results, withHints]) => ({ outcome, results, withHints }));
  const players = rows.reduce((sum, row) => sum + row.results, 0);
  const wins = rows
    .filter((row) => !isLoss(row.outcome))
    .reduce((sum, row) => sum + row.results, 0);
  return { players, wins, rows };
})();

const SAMPLE_BOARD = [
  ["Fjällräven", "9 840"],
  ["Kustpilen", "9 615"],
  ["Norrskenet", "9 402"],
] as const;

/** A board's top rows, for the Topplista teaser. */
function SampleBoard() {
  return (
    <ol className="leaderboard-rows">
      {SAMPLE_BOARD.map(([name, score], index) => (
        <li key={name} className="leaderboard-row">
          <span className="leaderboard-rank">{index + 1}</span>
          <span className="leaderboard-name">{name}</span>
          <span className="leaderboard-score">{score}</span>
        </li>
      ))}
    </ol>
  );
}
