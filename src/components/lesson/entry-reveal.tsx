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
    <>
      <header className="flex flex-col gap-base">
        <p className="text-muted-foreground">
          Lesson {lesson.index} complete
        </p>
        <h1
          id="reveal-heading"
          ref={headingRef}
          tabIndex={-1}
          className="text-display outline-none"
        >
          How much did you catch?
        </h1>
        <p>
          Tap each {noun} you could not understand yet. Tap again to change
          your mind. Nothing saves until you submit.
        </p>
      </header>

      {/* Screen-reader-only load announcement for the phase switch. */}
      <p role="status" className="sr-only">
        Reviewing {lesson.entries.length} {lesson.entries.length === 1 ? noun : `${noun}s`}
      </p>

      <ul role="group" aria-label={`Lesson ${noun}s`} className="flex flex-col gap-base">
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
      <footer className="sticky bottom-0 mt-auto flex flex-col gap-base bg-background pt-base pb-safe-bottom">
        {/* Live count of marks while choosing. */}
        <p role="status">{markedCountLabel(missed.size, noun)}</p>

        <Button
          variant="default"
          size="lg"
          onClick={onSubmitGrading}
          className="min-h-touch w-full"
        >
          Submit grading
        </Button>

        {/* Escape hatch that matches the commit rule: leaving here keeps the
            attempt resumable and writes no learning progress. */}
        <Button
          variant="ghost"
          onClick={onLeaveWithoutSaving}
          className="min-h-touch self-center"
        >
          Leave without saving
        </Button>
      </footer>
    </>
  );
}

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
    <li>
      <button
        type="button"
        aria-pressed={marked}
        onClick={onToggle}
        className={cn(
          "flex min-h-touch w-full items-start justify-between gap-base rounded-lg border px-base py-base text-left transition-colors [transition-duration:var(--duration-fast)] [transition-timing-function:var(--ease-default)]",
          marked
            ? "border-destructive bg-destructive/10"
            : "border-border bg-card shadow-card hover:bg-muted",
        )}
      >
        <span className="min-w-0">
          <span className="block text-body wrap-anywhere">{entry.es}</span>
          <span className="mt-0.5 block text-heading wrap-anywhere">
            {entry.en}
          </span>
        </span>
        {/* Non-color mark indicator: the glyph appears/disappears alongside
            the border and tint changes, and aria-pressed announces state. */}
        {marked ? (
          <X size={20} weight="fill" aria-hidden className="mt-0.5 shrink-0" />
        ) : null}
      </button>
    </li>
  );
}
