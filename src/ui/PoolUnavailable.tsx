import "./GlobalStatsPanel.css";

/** Stands in for a pool that couldn't be loaded, with _Försök igen_. */
export function PoolUnavailable({ onRetry }: { onRetry: () => void }) {
  return (
    <div role="alert" className="global-stats-unavailable">
      <p className="global-stats-note">Global statistik kan inte visas just nu</p>
      <button type="button" className="global-stats-retry" onClick={onRetry}>
        Försök igen
      </button>
    </div>
  );
}
