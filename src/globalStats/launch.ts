/**
 * The launch switch. Until global stats launch, the opt-in (_Gå med_) and every tab behind it
 * show only in local development and on PR previews; the launch ticket sets this to true.
 */
export const GLOBAL_STATS_LAUNCHED = false;

/** Whether this build shows global stats: launched, or a dev server or PR preview build. */
export function globalStatsShown(): boolean {
  return (
    GLOBAL_STATS_LAUNCHED ||
    import.meta.env.DEV === true ||
    import.meta.env.AKLE_PREVIEW_BUILD === true
  );
}
