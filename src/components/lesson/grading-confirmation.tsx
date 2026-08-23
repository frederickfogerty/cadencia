import { useEffect, useRef } from "react";
import { CheckCircle } from "@phosphor-icons/react";

import { Button } from "@/components/ui/button";
import { gradingConfirmation } from "@/lib/grading";
import type { Lesson } from "@/lib/course";

interface GradingConfirmationProps {
  lesson: Lesson;
  /** How many entries the learner marked as missed before submitting. */
  missedCount: number;
  onBackToLessons: () => void;
}

/**
 * Post-submit confirmation: proof that the explicit submission committed
 * progress, then the way back to the course list. The summary sentence is
 * generated from store-provable rules (missed -> due tomorrow; clean recall
 * -> nothing due soon).
 */
export function GradingConfirmation({
  lesson,
  missedCount,
  onBackToLessons,
}: GradingConfirmationProps) {
  const headingRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    headingRef.current?.focus();
  }, []);

  const noun = lesson.kind === "phrases" ? "phrase" : "word";

  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-gutter py-gutter text-center">
      <p role="status" className="sr-only">
        Grading submitted. Progress saved.
      </p>

      <span
        aria-hidden
        className="flex size-16 items-center justify-center rounded-full bg-primary"
      >
        <CheckCircle
          weight="fill"
          className="size-9 text-primary-foreground"
        />
      </span>

      <h1 ref={headingRef} tabIndex={-1} className="text-display outline-none">
        Progress saved!
      </h1>

      <p>{gradingConfirmation(noun, lesson.entries.length, missedCount)}</p>

      <Button variant="default" size="lg" onClick={onBackToLessons} className="min-h-touch">
        Back to lessons
      </Button>
    </div>
  );
}
