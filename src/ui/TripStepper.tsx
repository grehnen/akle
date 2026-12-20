import "./TripStepper.css";

/**
 * ‹ Resa #n ›: steps through the daily trips from #1 up to today's, never past it. The arrows
 * stay focusable at either end (aria-disabled, not disabled) so keyboard focus isn't lost there.
 */
export function TripStepper({
  tripNumber,
  today,
  onStep,
}: {
  tripNumber: number;
  today: number;
  onStep: (tripNumber: number) => void;
}) {
  const atFirst = tripNumber <= 1;
  const atToday = tripNumber >= today;
  return (
    <div className="trip-stepper" role="group" aria-label="Välj resa">
      <button
        type="button"
        aria-label="Föregående resa"
        aria-disabled={atFirst}
        onClick={() => !atFirst && onStep(tripNumber - 1)}
      >
        ‹
      </button>
      <p className="trip-stepper-label" aria-live="polite">
        Resa #{tripNumber}
        {atToday && " (i dag)"}
      </p>
      <button
        type="button"
        aria-label="Nästa resa"
        aria-disabled={atToday}
        onClick={() => !atToday && onStep(tripNumber + 1)}
      >
        ›
      </button>
    </div>
  );
}
