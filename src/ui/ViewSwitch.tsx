import "./ViewSwitch.css";

/** Two or more ways to show the same thing, side by side with the chosen one pressed. */
export function ViewSwitch<View extends string>({
  label,
  views,
  chosen,
  onChoose,
}: {
  /** What the choice is of, for screen readers. */
  label: string;
  views: readonly { view: View; name: string }[];
  chosen: View;
  onChoose: (view: View) => void;
}) {
  return (
    <div className="stats-view-switch" role="group" aria-label={label}>
      {views.map(({ view, name }) => (
        <button
          key={view}
          type="button"
          aria-pressed={view === chosen}
          onClick={() => onChoose(view)}
        >
          {name}
        </button>
      ))}
    </div>
  );
}
