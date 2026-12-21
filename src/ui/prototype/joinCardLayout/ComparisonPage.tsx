/**
 * PROTOTYPE (throwaway): the _Gå med_ card variants in a stub daily result view, under the
 * ‹ Resa #57 (i dag) › stepper in the Global statistik tab. Without `?variant` every variant is
 * shown in a phone (390 px) and a desktop frame; with it, just that variant at the real width.
 */
import { type ReactNode, useEffect, useState } from "react";
import "../../ResultView.css";
import "../../GlobalStatsPanel.css";
import { JoinCard } from "../../JoinCard";
import { TripStepper } from "../../TripStepper";
import { PrototypeSwitcher } from "./PrototypeSwitcher";
import {
  VARIANT_NAMES,
  VARIANTS,
  type VariantKey,
  type VariantProps,
  prototypeVariant,
} from "./variants";

function StubResult({ children }: { children: ReactNode }) {
  const [trip, setTrip] = useState(57);
  return (
    <div className="result-view">
      <div className="result-header">
        <p className="result-outcome">Klarad på +2</p>
        <p className="result-emoji">🟩🟩🟨🟩</p>
      </div>
      <div role="tablist" aria-label="Resultat" className="result-tabs">
        {["Global statistik", "Min rutt", "Kortaste rutt", "Min statistik"].map((name, index) => (
          <button key={name} type="button" role="tab" aria-selected={index === 0}>
            {name}
          </button>
        ))}
      </div>
      <div className="result-panel">
        <section className="global-stats" aria-label="Global statistik">
          <TripStepper tripNumber={trip} today={57} onStep={setTrip} />
          {children}
        </section>
      </div>
    </div>
  );
}

function Frame({ label, width, children }: { label: string; width: string; children: ReactNode }) {
  return (
    <figure className="jcp-frame">
      <figcaption>{label}</figcaption>
      {/* Pads like <main> does, so the result view is as wide as on a device this wide. */}
      <div className="jcp-viewport" style={{ width }}>
        {children}
      </div>
    </figure>
  );
}

function VariantRow({ variant }: { variant: VariantKey }) {
  const Card = VARIANTS[variant];
  const states: [string, VariantProps][] = [
    ["Med 4 tidigare resultat", { earlierResults: 4 }],
    ["Hopfälld (efter Inte nu)", { folded: true }],
  ];
  return (
    <section className="jcp-variant" id={`variant-${variant}`}>
      <h2>
        {variant} · {VARIANT_NAMES[variant]}
      </h2>
      <div className="jcp-frames">
        <Frame label="Telefon, 390 px" width="390px">
          <StubResult>
            <Card />
          </StubResult>
        </Frame>
        <Frame label="Dator, 56rem-sida" width="56rem">
          <StubResult>
            <Card />
          </StubResult>
        </Frame>
      </div>
      <div className="jcp-frames">
        {states.map(([label, props]) => (
          <Frame key={label} label={`Telefon · ${label}`} width="390px">
            <StubResult>
              <Card {...props} />
            </StubResult>
          </Frame>
        ))}
      </div>
    </section>
  );
}

export function ComparisonPage() {
  const [variant, setVariant] = useState(prototypeVariant);
  useEffect(() => {
    const onPop = () => setVariant(prototypeVariant());
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);
  const Card = variant && VARIANTS[variant];
  return (
    <main className={Card ? "jcp jcp-solo" : "jcp"}>
      <p className="jcp-banner">
        PROTOTYP · Gå med-kortet · {variant ? `${variant} (${VARIANT_NAMES[variant]})` : "alla"}
      </p>
      {Card ? (
        <>
          <StubResult>
            <Card />
          </StubResult>
          <StubResult>
            <Card earlierResults={4} />
          </StubResult>
          <StubResult>
            <Card folded />
          </StubResult>
        </>
      ) : (
        <>
          <section className="jcp-variant">
            <h2>Nuvarande kort (för jämförelse)</h2>
            <div className="jcp-frames">
              <Frame label="Telefon, 390 px" width="390px">
                <StubResult>
                  <JoinCard shows="Global statistik" onJoin={() => {}} />
                </StubResult>
              </Frame>
              <Frame label="Dator, 56rem-sida" width="56rem">
                <StubResult>
                  <JoinCard shows="Global statistik" onJoin={() => {}} />
                </StubResult>
              </Frame>
            </div>
          </section>
          {(["A", "B", "C"] as const).map((key) => (
            <VariantRow key={key} variant={key} />
          ))}
        </>
      )}
      <PrototypeSwitcher current={variant} onChange={setVariant} />
    </main>
  );
}
