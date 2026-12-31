import "./ViewSwitch.css";

/** Two or more ways to show the same thing, side by side with the chosen one pressed. */
export function ViewSwitch<View extends string>({
  label,
  views,
  chosen,
  busy,
  onChoose,
}: {
  /** What the choice is of, for screen readers. */
  label: string;
  views: readonly { view: View; name: string }[];
  chosen: View;
  /** While a choice is being saved; `onChoose` must then do nothing. */
  busy?: boolean;
  onChoose: (view: View) => void;
}) {
  return (
    <div className="stats-view-switch" role="group" aria-label={label}>
      {views.map(({ view, name }) => (
        <button
          key={view}
          type="button"
          aria-pressed={view === chosen}
          aria-disabled={busy}
          onClick={() => onChoose(view)}
        >
          {name}
        </button>
      ))}
    </div>
  );
}
