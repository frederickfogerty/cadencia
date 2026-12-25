import { useEffect, useRef } from "react";

import { ArrowSquareOut } from "@phosphor-icons/react";

import { RhythmArt } from "@/components/brand/rhythm-art";
import { Button, buttonVariants } from "@/components/ui/button";
import { gradingConfirmation } from "@/lib/grading";
import type { Lesson } from "@/lib/course";
import { lessonCover } from "@/lib/rhythm";
import { spotifyUrl } from "@/lib/songs";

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
 * -> nothing due soon). A song lesson first sends the learner off to hear its
 * words in the song itself.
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

  const total = lesson.entries.length;

  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-6 py-gutter text-center">
      <p role="status" className="sr-only">
        Grading submitted. Progress saved.
      </p>

      {/* Decorative: the sentence below says the same thing in words. */}
      <div aria-hidden className="relative size-ring">
        <RhythmArt
          rhythm={lessonCover(lesson.index).rhythm}
          className="size-full"
        />
        <div className="absolute inset-0 grid place-items-center">
          <p
            data-sleeve="ink"
            className="grid size-32 place-items-center rounded-full bg-background font-display text-display text-foreground"
          >
            {total - missedCount}/{total}
          </p>
        </div>
      </div>

      <h1 ref={headingRef} tabIndex={-1} className="font-display text-display outline-none">
        Progress saved!
      </h1>

      <p className="max-w-xs">
        {gradingConfirmation(noun, total, missedCount)}
      </p>

      {lesson.song ? (
        <section
          aria-labelledby="listen-heading"
          className="flex max-w-md flex-col items-center gap-4"
        >
          <h2 id="listen-heading" className="font-display text-title">
            Now go and listen to <span lang="es">{lesson.song.title}</span>
          </h2>
          <p>See if you can recognise the words from this lesson:</p>
          <p lang="es" className="text-heading">
            {lesson.entries.map((entry) => entry.es).join(", ")}
          </p>
          <a
            href={spotifyUrl(lesson.song)}
            target="_blank"
            rel="noreferrer"
            className={buttonVariants({ size: "lg" })}
          >
            Listen on Spotify
            <ArrowSquareOut weight="bold" aria-hidden />
          </a>
        </section>
      ) : null}

      <Button
        size="lg"
        variant={lesson.song ? "outline" : "default"}
        onClick={onBackToLessons}
      >
        Back to lessons
      </Button>
    </div>
  );
}
