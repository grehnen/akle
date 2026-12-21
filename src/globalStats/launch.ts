/**
 * The launch switch. On since global stats launched (#246); set it to false to hide the opt-in
 * (_Gå med_) and every tab behind it everywhere but local development and PR previews again.
 */
export const GLOBAL_STATS_LAUNCHED = true;

/** Whether this build shows global stats: launched, or a dev server or PR preview build. */
export function globalStatsShown(): boolean {
  return (
    GLOBAL_STATS_LAUNCHED ||
    import.meta.env.DEV === true ||
    import.meta.env.AKLE_PREVIEW_BUILD === true
  );
}
