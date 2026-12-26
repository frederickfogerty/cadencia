import { useEffect, useMemo, useState } from "react";
import { Eye, EyeSlash } from "@phosphor-icons/react";
import { useLocation } from "wouter";

import { BackButton } from "@/components/back-button";
import { EntryReveal } from "@/components/lesson/entry-reveal";
import { GradingConfirmation } from "@/components/lesson/grading-confirmation";
import { OfflineSaveNotice } from "@/components/lesson/offline-save-notice";
import { TransportCard } from "@/components/lesson/transport-card";
import { WordCaption } from "@/components/lesson/word-caption";
import { Button } from "@/components/ui/button";
import { useLessonPlayer } from "@/hooks/use-lesson-player";
import { useLockScreenControls } from "@/hooks/use-lock-screen-controls";
import { usePageSleeve } from "@/hooks/use-page-sleeve";
import { useSaveLessonOffline } from "@/hooks/use-save-lesson-offline";
import type { Lesson } from "@/lib/course";
import { currentWord } from "@/lib/current-word";
import { formatDuration } from "@/lib/duration";
import { toggleMissed } from "@/lib/grading";
import { splitLessonTitle } from "@/lib/lesson-title";
import { lessonCover } from "@/lib/rhythm";
import { cn } from "@/lib/utils";
import { useProgressStore } from "@/stores/progress-store";
import { useResumeStore } from "@/stores/resume-store";
import { useSettingsStore } from "@/stores/settings-store";

interface LessonLoopProps {
  lesson: Lesson;
  /** Where this lesson sits, shown opposite the back button. */
  position: string;
  /** Off for lessons whose audio is not a file the worker can store. */
  saveOffline?: boolean;
  /** Runs after grading is committed. */
  onGraded?: () => void;
}

/**
 * The P2 loop for one lesson: eyes-free playback -> entry reveal -> explicit
 * grading -> progress confirmation. Render it with the lesson id as key.
 *
 * Commit-rule wiring: playback and position saves touch ONLY the resume
 * store; this component calls commitGrading exactly once, inside the submit
 * handler, together with clearAttempt. Leaving at any earlier point leaves
 * an ungraded, resumable attempt and writes no learning progress.
 */
export function LessonLoop({
  lesson,
  position,
  saveOffline = true,
  onGraded,
}: LessonLoopProps) {
  const navigate = useLocation()[1];

  // The whole page takes on the lesson's sleeve.
  const cover = lessonCover(lesson.index);
  usePageSleeve(cover.sleeve);

  const wordStarts = useMemo(
    () => lesson.entries.map((entry) => entry.startSeconds),
    [lesson],
  );
  const player = useLessonPlayer({
    lessonId: lesson.id,
    audioPath: lesson.audioPath,
    introSeconds: lesson.introSeconds,
    wordStarts,
  });

  const { name } = splitLessonTitle(lesson.title);
  useLockScreenControls({ title: name, artist: position, controller: player });

  const commitGrading = useProgressStore((s) => s.commitGrading);
  const clearAttempt = useResumeStore((s) => s.clearAttempt);

  const [missed, setMissed] = useState<ReadonlySet<string>>(new Set());
  const [gradingSubmitted, setGradingSubmitted] = useState(false);

  // Cache-on-first-play (docs/PLAN.md P3): once playback has started the
  // worker stores a complete copy while streaming continues; its outcome is
  // surfaced under the transport (never during eyes-free playback).
  const [started, setStarted] = useState(false);
  useEffect(() => {
    if (player.state === "playing") setStarted(true);
  }, [player.state]);
  const offlineSave = useSaveLessonOffline({
    lessonId: lesson.id,
    audioPath: lesson.audioPath,
    playbackStarted: saveOffline && started,
  });

  // Eyes-free rule (docs/PLAN.md P2): while audio plays the transport is alone
  // on the page - no chrome, and no word unless asked for. The rest fades out and is inert,
  // but keeps its space, so the control never moves under the learner's thumb.
  const eyesFree = player.state === "playing";

  // Pausing keeps the word, because that is when there is time to read it.
  const showWords = useSettingsStore((s) => s.showWords);
  const setShowWords = useSettingsStore((s) => s.setShowWords);
  const underWay =
    eyesFree || player.state === "paused" || player.state === "interrupted";
  const word =
    showWords && underWay ? currentWord(lesson, player.currentTime) : null;

  if (gradingSubmitted) {
    return (
      <GradingConfirmation
        lesson={lesson}
        missedCount={missed.size}
        onBackToLessons={() => navigate("/")}
      />
    );
  }

  if (player.state === "completed") {
    return (
      <EntryReveal
        lesson={lesson}
        missed={missed}
        onToggleMissed={(entryId) =>
          setMissed((prev) => toggleMissed(prev, entryId))
        }
        onLeaveWithoutSaving={() => navigate("/")}
        onStartAgain={() => {
          setMissed(new Set());
          player.restart();
        }}
        onSubmitGrading={() => {
          // The single progress write of the whole lesson loop, plus the
          // attempt cleanup that makes the lesson read as completed.
          commitGrading({
            lessonId: lesson.id,
            taughtEntryIds: lesson.entries.map((e) => e.id),
            missedEntryIds: [...missed],
          });
          clearAttempt();
          setGradingSubmitted(true);
          onGraded?.();
        }}
      />
    );
  }

  const noun = lesson.kind === "phrases" ? "phrases" : "words";
  const chrome = cn(
    "transition-opacity duration-(--duration-base)",
    eyesFree && "opacity-0",
  );
  return (
    <>
      <header
        inert={eyesFree}
        className={cn("flex items-center justify-between", chrome)}
      >
        <BackButton />
        <p className="text-label">{position}</p>
      </header>

      <div className="flex flex-1 flex-col items-center justify-evenly gap-4 py-2">
        {/* The word takes the place of the title. The height fits two lines
            of either, so the control below stays where it is. */}
        <div className="grid min-h-32 place-items-center *:col-start-1 *:row-start-1">
          <section
            aria-label="Lesson details"
            inert={eyesFree}
            className={cn(
              "flex flex-col items-center gap-2 text-center",
              chrome,
              word && "opacity-0",
            )}
          >
            <h1 className="max-w-[16ch] font-display text-display wrap-break-word">
              {name}
            </h1>
            <p>
              {lesson.entries.length} {noun},{" "}
              {formatDuration(lesson.durationSeconds)}
            </p>
          </section>
          {word ? <WordCaption word={word} /> : null}
        </div>

        <div className="flex flex-col items-center gap-1">
          <TransportCard
            controller={player}
            rhythm={cover.rhythm}
            noun={lesson.kind === "phrases" ? "phrase" : "word"}
          />
          <Button variant="ghost" onClick={() => setShowWords(!showWords)}>
            {showWords ? (
              <EyeSlash weight="bold" aria-hidden />
            ) : (
              <Eye weight="bold" aria-hidden />
            )}
            {showWords ? "Hide" : "Show"} {noun}
          </Button>
        </div>

        <div
          inert={eyesFree}
          className={cn(
            "flex min-h-20 flex-col items-center gap-base text-center",
            chrome,
          )}
        >
          <p className="max-w-xs text-pretty">
            Listen straight through. You review the {noun} afterwards.
          </p>
          {eyesFree ? null : <OfflineSaveNotice controller={offlineSave} />}
        </div>
      </div>
    </>
  );
}
