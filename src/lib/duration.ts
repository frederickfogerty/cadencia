/**
 * Shared human formatting for lesson durations ("about 5 min").
 * Lessons run a few minutes by design (docs/PROJECT.md), so sub-minute
 * durations round up to 1 rather than reading "about 0 min".
 */
export function formatDuration(seconds: number): string {
  return `about ${Math.max(1, Math.round(seconds / 60))} min`;
}
