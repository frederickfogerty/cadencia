import { useEffect, useRef } from "react";
import { X } from "@phosphor-icons/react";

import { Button } from "@/components/ui/button";
import { markedCountLabel } from "@/lib/grading";
import { cn } from "@/lib/utils";
import type { LessonEntry, Lesson } from "@/lib/course";

interface EntryRevealProps {
  lesson: Lesson;
  /** Entry ids the learner has marked as missed so far. */
  missed: ReadonlySet<string>;
  onToggleMissed: (entryId: string) => void;
  onSubmitGrading: () => void;
  /** Hear the whole lesson again before grading it. */
  onStartAgain: () => void;
  /** Exit without submitting; the attempt stays resumable, nothing saved. */
  onLeaveWithoutSaving: () => void;
}

/**
 * Entry reveal + self-grading (docs/PLAN.md P2). Every taught entry is shown
 * with its Spanish phrase and English meaning; the learner taps the ones they
 * could not understand and taps again to undo a mis-mark. Progress commits
 * ONLY when "Submit grading" is pressed - leaving this screen without
 * submitting keeps the attempt resumable and writes no progress.
 */
export function EntryReveal({
  lesson,
  missed,
  onToggleMissed,
  onSubmitGrading,
  onStartAgain,
  onLeaveWithoutSaving,
}: EntryRevealProps) {
  const headingRef = useRef<HTMLHeadingElement>(null);

  // Move keyboard/AT focus into the new phase; programmatic focus does not
  // trigger :focus-visible rings.
  useEffect(() => {
    headingRef.current?.focus();
  }, []);

  const noun = lesson.kind === "phrases" ? "phrase" : "word";

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-6 pt-6">
      <header className="flex flex-col gap-3">
        <h1
          id="reveal-heading"
          ref={headingRef}
          tabIndex={-1}
          className="font-display text-display outline-none"
        >
          How much did you catch?
        </h1>
        <p className="max-w-prose">
          Tap each {noun} you could not understand yet. Tap again to change
          your mind. Nothing saves until you submit.
        </p>
      </header>

      {/* Screen-reader-only load announcement for the phase switch. */}
      <p role="status" className="sr-only">
        Reviewing {lesson.entries.length} {lesson.entries.length === 1 ? noun : `${noun}s`}
      </p>

      <ul
        aria-label={`Lesson ${noun}s`}
        className="grid gap-2 sm:grid-cols-2 sm:gap-3 lg:grid-cols-3"
      >
        {lesson.entries.map((entry) => (
          <EntryChip
            key={entry.id}
            entry={entry}
            marked={missed.has(entry.id)}
            onToggle={() => onToggleMissed(entry.id)}
          />
        ))}
      </ul>

      {/* Sticky above the iOS home indicator: safe-area bottom padding keeps
          the submit action tappable on notched devices (P3 polish). */}
      <footer className="sticky bottom-0 -mx-gutter mt-auto flex flex-col gap-2 bg-background px-gutter pt-4 pb-safe-bottom sm:mx-0 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:px-0">
        {/* Live count of marks while choosing. */}
        <p role="status" className="text-center text-label sm:text-left">
          {markedCountLabel(missed.size, noun)}
        </p>

        <div className="flex flex-col items-center gap-1 sm:flex-row-reverse sm:gap-3">
          <Button size="lg" onClick={onSubmitGrading} className="w-full sm:w-auto">
            Submit grading
          </Button>

          {/* Escape hatch that matches the commit rule: leaving here keeps the
              attempt resumable and writes no learning progress. */}
          <div className="flex flex-wrap justify-center">
            <Button variant="ghost" onClick={onStartAgain}>
              Start again
            </Button>
            <Button variant="ghost" onClick={onLeaveWithoutSaving}>
              Leave without saving
            </Button>
          </div>
        </div>
      </footer>
    </div>
  );
}

/**
 * One phrase. Unmarked is a paper card with an empty circle; marked inverts to
 * ink with a cross, so the state reads without relying on hue.
 */
function EntryChip({
  entry,
  marked,
  onToggle,
}: {
  entry: LessonEntry;
  marked: boolean;
  onToggle: () => void;
}) {
  return (
    <li className="flex">
      <button
        type="button"
        data-sleeve={marked ? "ink" : "paper"}
        aria-pressed={marked}
        onClick={onToggle}
        className="flex w-full items-center justify-between gap-base rounded-lg bg-background px-gutter py-4 text-left text-foreground transition-[background-color,color,transform] duration-(--duration-fast) ease-default active:scale-98"
      >
        <span className="min-w-0">
          <span
            lang="es"
            className="block font-display text-title wrap-break-word"
          >
            {entry.es}
          </span>
          <span className="mt-0.5 block text-muted-foreground wrap-break-word">
            {entry.en}
          </span>
        </span>
        <span
          aria-hidden
          className={cn(
            "grid size-8 shrink-0 place-items-center rounded-full border-2",
            marked
              ? "border-primary bg-primary text-primary-foreground"
              : "border-input",
          )}
        >
          {marked ? <X size={18} weight="bold" /> : null}
        </span>
      </button>
    </li>
  );
}
