import { useState, useEffect } from "react";
import { useLocation, useParams } from "wouter";

import { BackButton } from "@/components/back-button";
import { LoadError } from "@/components/load-error";
import { EntryReveal } from "@/components/lesson/entry-reveal";
import { GradingConfirmation } from "@/components/lesson/grading-confirmation";
import { OfflineSaveNotice } from "@/components/lesson/offline-save-notice";
import { TransportCard } from "@/components/lesson/transport-card";
import { formatDuration } from "@/lib/duration";
import { useCourseManifest } from "@/lib/course";
import { toggleMissed } from "@/lib/grading";
import { splitLessonTitle } from "@/lib/lesson-title";
import { lessonCover } from "@/lib/rhythm";
import { cn } from "@/lib/utils";
import { useLessonPlayer } from "@/hooks/use-lesson-player";
import { useLockScreenControls } from "@/hooks/use-lock-screen-controls";
import { usePageSleeve } from "@/hooks/use-page-sleeve";
import { useSaveLessonOffline } from "@/hooks/use-save-lesson-offline";
import { useProgressStore } from "@/stores/progress-store";
import { useResumeStore } from "@/stores/resume-store";

/**
 * /lesson/:id - the P2 loop: eyes-free playback -> entry reveal -> explicit
 * grading -> progress confirmation -> course list.
 *
 * Commit-rule wiring: playback and position saves touch ONLY the resume
 * store; this page calls commitGrading exactly once, inside the submit
 * handler, together with clearAttempt. Leaving at any earlier point leaves
 * an ungraded, resumable attempt and writes no learning progress.
 */
export default function LessonPlayerPage() {
  const params = useParams<{ id: string }>();
  const lessonId = params.id ?? "";
  const navigate = useLocation()[1];

  const manifestState = useCourseManifest();
  const lesson =
    manifestState.status === "ready"
      ? manifestState.manifest.lessons.find((l) => l.id === lessonId)
      : undefined;

  // The whole page takes on the lesson's sleeve.
  const cover = lesson ? lessonCover(lesson.index) : null;
  usePageSleeve(cover?.sleeve ?? null);

  const player = useLessonPlayer({
    lessonId,
    audioPath: lesson?.audioPath ?? "",
    introSeconds: lesson?.introSeconds ?? 0,
  });

  useLockScreenControls({
    title: lesson ? splitLessonTitle(lesson.title).name : "",
    artist: lesson ? `Lesson ${lesson.index}` : "",
    controller: player,
  });

  const commitGrading = useProgressStore((s) => s.commitGrading);
  const clearAttempt = useResumeStore((s) => s.clearAttempt);

  const [missed, setMissed] = useState<ReadonlySet<string>>(new Set());
  const [gradingSubmitted, setGradingSubmitted] = useState(false);

  // Cache-on-first-play (docs/PLAN.md P3): once THIS lesson's playback has
  // started the worker stores a complete copy while streaming continues; its
  // outcome is surfaced under the transport (never during eyes-free
  // playback). Keyed by lesson id because the page instance survives route
  // param changes - opening another lesson must not inherit its start.
  const [startedLessonId, setStartedLessonId] = useState<string | null>(null);
  useEffect(() => {
    if (player.state === "playing" && lessonId) setStartedLessonId(lessonId);
  }, [lessonId, player.state]);
  const offlineSave = useSaveLessonOffline({
    lessonId,
    audioPath: lesson?.audioPath ?? "",
    playbackStarted: startedLessonId !== null && startedLessonId === lessonId,
  });

  // Eyes-free rule (docs/PLAN.md P2): while audio plays the transport is alone
  // on the page - no entry text, no chrome. The rest fades out and is inert,
  // but keeps its space, so the control never moves under the learner's thumb.
  const eyesFree = player.state === "playing";

  let content: React.ReactNode;
  if (manifestState.status === "loading") {
    content = (
      <>
        <p role="status" className="sr-only">
          Loading lesson
        </p>
        <div
          aria-hidden
          className="flex flex-1 animate-pulse flex-col items-center justify-center"
        >
          <div className="size-ring rounded-full bg-foreground/10" />
        </div>
      </>
    );
  } else if (manifestState.status === "error") {
    content = (
      <>
        <header>
          <BackButton />
        </header>
        <LoadError headingLevel="h1" onRetry={manifestState.retry} />
      </>
    );
  } else if (!lesson || !cover) {
    content = (
      <>
        <header>
          <BackButton />
        </header>
        <div className="flex flex-1 flex-col items-center justify-center gap-base pb-gutter text-center">
          <h1 className="font-display text-display">Lesson not found</h1>
          <p>This lesson does not exist in your course.</p>
        </div>
      </>
    );
  } else if (gradingSubmitted) {
    content = (
      <GradingConfirmation
        lesson={lesson}
        missedCount={missed.size}
        onBackToLessons={() => navigate("/")}
      />
    );
  } else if (player.state === "completed") {
    content = (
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
        }}
      />
    );
  } else {
    const noun = lesson.kind === "phrases" ? "phrases" : "words";
    const { name } = splitLessonTitle(lesson.title);
    const chrome = cn(
      "transition-opacity duration-(--duration-base)",
      eyesFree && "opacity-0",
    );
    content = (
      <>
        <header
          inert={eyesFree}
          className={cn("flex items-center justify-between", chrome)}
        >
          <BackButton />
          <p className="text-label">
            Lesson {lesson.index} of {manifestState.manifest.lessons.length}
          </p>
        </header>

        <div className="flex flex-1 flex-col items-center justify-evenly gap-6 py-4">
          <section
            aria-label="Lesson details"
            inert={eyesFree}
            className={cn("flex flex-col items-center gap-2 text-center", chrome)}
          >
            <h1 className="max-w-[16ch] font-display text-display wrap-break-word">
              {name}
            </h1>
            <p>
              {lesson.entries.length} {noun},{" "}
              {formatDuration(lesson.durationSeconds)}
            </p>
          </section>

          <TransportCard controller={player} rhythm={cover.rhythm} />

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

  return <main className="flex flex-1 flex-col pt-3">{content}</main>;
}
