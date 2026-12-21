import { useId, useState } from "react";
import { AppLink } from "./AppLink";
import { PRIVACY_PATH } from "./PrivacyNotice";
import "./JoinCard.css";

/**
 * The _Gå med_ card, standing in for what a joined player sees (Global statistik, a Topplista)
 * until they join. _Inte nu_ only folds the card away for now: nothing is kept, so the card is
 * back in every result view until the player joins. The folded card's _Gå med_ only unfolds it:
 * joining happens only where the disclosure text and the privacy link are in view.
 */
export function JoinCard({
  shows,
  onJoin,
}: {
  /** What joining shows, as the folded card names it: "Global statistik", "Topplistan". */
  shows: string;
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
