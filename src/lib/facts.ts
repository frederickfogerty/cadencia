import type { CourseManifest } from "./course";

/**
 * Salsa fun-facts (docs/PROJECT.md): bite-size culture facts ship as data on
 * taught entries (`fact` fields in the manifest) — nothing hardcoded here.
 */

export interface SalsaFact {
  entryId: string;
  es: string;
  fact: string;
}

/** All facts across the course, in manifest order (stable rotation source). */
export function collectFacts(manifest: CourseManifest): SalsaFact[] {
  const facts: SalsaFact[] = [];
  for (const lesson of manifest.lessons) {
    for (const entry of lesson.entries) {
      if (entry.fact) {
        facts.push({ entryId: entry.id, es: entry.es, fact: entry.fact });
      }
    }
  }
  return facts;
}

/**
 * Deterministic starting index per mount/session: derived from the UTC date
 * so it rotates daily, is stable within a session, and never depends on
 * Math.random() (which would reshuffle on every render/mount).
 */
export function initialFactIndex(count: number, now: Date): number {
  if (count <= 0) return 0;
  const utcDay = Math.floor(now.getTime() / 24 / 60 / 60 / 1000);
  return utcDay % count;
}

/** Next index in the fixed cycle (wraps to keep rotation deterministic). */
export function nextFactIndex(index: number, count: number): number {
  if (count <= 0) return 0;
  return (index + 1) % count;
}
