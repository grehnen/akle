/**
 * PROTOTYPE (throwaway): three layouts for the _Gå med_ card ("Jämför dig med alla"), which
 * stands in for Global statistik / Topplista until the player joins. The current card centres its
 * heading and body but left-aligns its buttons; each variant gives the card one alignment.
 *
 *   A. All left-aligned: one left edge for heading, body and buttons.
 *   B. Teaser chart: a faded, blurred sample column chart heads the card as a preview.
 *   C. Icon row: a chart icon beside the text, buttons bottom-right with _Gå med_ last.
 *
 * Open with `?prototype=join-card` (all variants, phone and desktop frames side by side) or add
 * `&variant=A|B|C` to see one at the real viewport width. Dev builds only.
 */
import { useId, useState } from "react";
import type { DailyPool } from "../../../api/contract";
import { AppLink } from "../../AppLink";
import { PoolChart } from "../../PoolChart";
import { PRIVACY_PATH } from "../../PrivacyNotice";
import { StatsIcon } from "../../StatsDialog";
import "../../JoinCard.css";
import "./prototype.css";

export type VariantKey = "A" | "B" | "C";

export const VARIANT_NAMES: Record<VariantKey, string> = {
  A: "Allt vänsterställt",
  B: "Diagram som smakprov",
  C: "Ikonrad",
};

export type VariantProps = {
  shows?: string;
  earlierResults?: number;
  /** Starts folded, as after _Inte nu_. */
  folded?: boolean;
  onJoin?: () => void;
};

function Body({ earlierResults = 0 }: { earlierResults?: number }) {
  return (
    <p className="jc-body">
      Gå med i Åkles globala statistik för att se hur andra spelade.{" "}
      {earlierResults > 0
        ? `Dina resultat, även dina ${earlierResults} tidigare, skickas pseudonymiserade till Åkles server.`
        : "Dina resultat skickas pseudonymiserade till Åkles server."}{" "}
      <AppLink href={PRIVACY_PATH}>Så hanteras din data</AppLink>
    </p>
  );
}

function Folded({ shows, onUnfold }: { shows: string; onUnfold: () => void }) {
  return (
    <p className="join-later jc-later">
      {shows} visas när du går med.{" "}
      <button type="button" className="join-later-button" onClick={onUnfold}>
        Gå med
      </button>
    </p>
  );
}

function useFold(folded: boolean) {
  const [later, setLater] = useState(folded);
  return { later, fold: () => setLater(true), unfold: () => setLater(false) };
}

const noop = () => {};

export function VariantA({
  shows = "Global statistik",
  earlierResults,
  folded = false,
  onJoin = noop,
}: VariantProps) {
  const headingId = useId();
  const { later, fold, unfold } = useFold(folded);
  if (later) return <Folded shows={shows} onUnfold={unfold} />;
  return (
    <section className="join-card jc-card jc-a" aria-labelledby={headingId}>
      <h3 id={headingId}>Jämför dig med alla</h3>
      <Body earlierResults={earlierResults} />
      <div className="join-actions jc-actions">
        <button type="button" className="join-button" onClick={onJoin}>
          Gå med
        </button>
        <button type="button" className="join-not-now jc-not-now" onClick={fold}>
          Inte nu
        </button>
      </div>
    </section>
  );
}

/** A plausible pool shape for the teaser; it's blurred and faded, never read as numbers. */
const TEASER_POOL: DailyPool = (() => {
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
  const wins = rows.slice(0, 10).reduce((sum, row) => sum + row.results, 0);
  return { players, wins, rows };
})();

export function VariantB({
  shows = "Global statistik",
  earlierResults,
  folded = false,
  onJoin = noop,
}: VariantProps) {
  const headingId = useId();
  const { later, fold, unfold } = useFold(folded);
  if (later) return <Folded shows={shows} onUnfold={unfold} />;
  return (
    <section className="join-card jc-card jc-b" aria-labelledby={headingId}>
      {/* Decorative: hidden from assistive tech, inert, blurred and grey so it never reads as data. */}
      <div className="jc-teaser" aria-hidden="true" inert>
        <PoolChart pool={TEASER_POOL} current={undefined} label="Exempel" />
      </div>
      <h3 id={headingId}>Jämför dig med alla</h3>
      <Body earlierResults={earlierResults} />
      <div className="join-actions jc-actions">
        <button type="button" className="join-button" onClick={onJoin}>
          Gå med
        </button>
        <button type="button" className="join-not-now jc-not-now" onClick={fold}>
          Inte nu
        </button>
      </div>
    </section>
  );
}

export function VariantC({
  shows = "Global statistik",
  earlierResults,
  folded = false,
  onJoin = noop,
}: VariantProps) {
  const headingId = useId();
  const { later, fold, unfold } = useFold(folded);
  if (later) return <Folded shows={shows} onUnfold={unfold} />;
  return (
    <section className="join-card jc-card jc-c" aria-labelledby={headingId}>
      <div className="jc-c-row">
        <span className="jc-c-icon">
          <StatsIcon />
        </span>
        <div className="jc-c-text">
          <h3 id={headingId}>Jämför dig med alla</h3>
          <Body earlierResults={earlierResults} />
        </div>
      </div>
      <div className="join-actions jc-actions jc-c-actions">
        <button type="button" className="join-not-now jc-not-now" onClick={fold}>
          Inte nu
        </button>
        <button type="button" className="join-button" onClick={onJoin}>
          Gå med
        </button>
      </div>
    </section>
  );
}

export const VARIANTS: Record<VariantKey, (props: VariantProps) => React.JSX.Element> = {
  A: VariantA,
  B: VariantB,
  C: VariantC,
};

export function prototypeVariant(): VariantKey | undefined {
  if (!import.meta.env.DEV) return undefined;
  const variant = new URLSearchParams(globalThis.location?.search ?? "").get("variant");
  return variant === "A" || variant === "B" || variant === "C" ? variant : undefined;
}
