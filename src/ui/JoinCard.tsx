import { useId, useState } from "react";
import { AppLink } from "./AppLink";
import { PRIVACY_PATH } from "./PrivacyNotice";
import "./JoinCard.css";
// PROTOTYPE (join card layout): `?variant=A|B|C` swaps the card in the real result view.
import { prototypeVariant, VARIANTS } from "./prototype/joinCardLayout/variants";

/**
 * The _Gå med_ card, standing in for what a joined player sees (Global statistik, a Topplista)
 * until they join. _Inte nu_ only folds the card away for now: nothing is kept, so the card is
 * back in every result view until the player joins. The folded card's _Gå med_ only unfolds it:
 * joining happens only where the disclosure text and the privacy link are in view.
 */
export function JoinCard({
  shows,
  earlierResults = 0,
  onJoin,
}: {
  /** What joining shows, as the folded card names it: "Global statistik", "Topplistan". */
  shows: string;
  /** Finished results on the device that joining sends too. */
  earlierResults?: number;
  onJoin: () => void;
}) {
  const [later, setLater] = useState(false);
  const headingId = useId();
  const variant = prototypeVariant();
  if (variant) {
    const Variant = VARIANTS[variant];
    return <Variant shows={shows} earlierResults={earlierResults} onJoin={onJoin} />;
  }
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
        Gå med i Åkles globala statistik för att se hur andra spelade.{" "}
        {earlierResults > 0
          ? `Dina resultat, även dina ${earlierResults} tidigare, skickas anonymt till Åkles server.`
          : "Dina resultat skickas anonymt till Åkles server."}{" "}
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
