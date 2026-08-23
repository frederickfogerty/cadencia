/**
 * Pure helpers for the entry-reveal grading screen (P2). The learner marks
 * the entries they could not understand; nothing here touches stores — the
 * page commits via progress-store only on explicit submission (commit rule).
 */

/** English plural for counts (1 -> singular). */
export function pluralize(
  count: number,
  singular: string,
  plural: string = `${singular}s`,
): string {
  return count === 1 ? singular : plural;
}

/** Toggle one entry inside the missed set (tap to mark, tap again to undo). */
export function toggleMissed(
  selected: ReadonlySet<string>,
  id: string,
): Set<string> {
  const next = new Set(selected);
  if (next.has(id)) {
    next.delete(id);
  } else {
    next.add(id);
  }
  return next;
}

/** aria-live line under the chips while the learner is still choosing. */
export function markedCountLabel(missed: number, noun: string): string {
  if (missed === 0) return "Nothing marked yet";
  return `${missed} ${pluralize(missed, noun)} marked for review`;
}

/**
 * Confirmation sentence after an explicit grading submission. Claims are
 * provable from progress-store rules: missed entries reset their streak and
 * are due back in exactly 1 day ("tomorrow"); fully recalled sets are due no
 * sooner than 3 days out, so "nothing needs review right now" holds.
 */
export function gradingConfirmation(
  noun: string,
  total: number,
  missed: number,
): string {
  const unit = pluralize(total, noun);
  if (missed === 0) {
    return `All ${total} ${unit} recalled. Nothing needs review right now.`;
  }
  const missedUnit = pluralize(missed, noun);
  return `${missed} of ${total} ${unit} marked as missed. We'll bring ${
    missed === 1 ? "it" : "them"
  } back tomorrow.`;
}
