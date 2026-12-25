/**
 * Manifest titles read "Series — Name" ("Salsa Phrases — Jaleos & Calls").
 * The name is what tells lessons apart, so it gets the display type and the
 * series becomes supporting text. Titles without a separator are all name.
 */
export function splitLessonTitle(title: string): {
  series: string | null;
  name: string;
} {
  const match = /^(.+?)\s+[—–-]\s+(.+)$/.exec(title);
  if (!match) return { series: null, name: title };
  return { series: match[1]!, name: match[2]! };
}
