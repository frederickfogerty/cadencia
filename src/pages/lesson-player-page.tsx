import { useState, useEffect } from "react";
import { Link, useLocation, useParams } from "wouter";
import { WarningCircle } from "@phosphor-icons/react";

import { EntryReveal } from "@/components/lesson/entry-reveal";
import { GradingConfirmation } from "@/components/lesson/grading-confirmation";
import { OfflineSaveNotice } from "@/components/lesson/offline-save-notice";
import { TransportCard } from "@/components/lesson/transport-card";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { formatDuration } from "@/lib/duration";
import { useCourseManifest } from "@/lib/course";
import { toggleMissed } from "@/lib/grading";
import { useLessonPlayer } from "@/hooks/use-lesson-player";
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

  const player = useLessonPlayer({
    lessonId,
    audioPath: lesson?.audioPath ?? "",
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

  // Eyes-free rule (docs/PLAN.md P2): while audio plays the page renders the
  // transport alone - no entry text, no chrome. Pausing restores context.
  const eyesFree = player.state === "playing";

  let content: React.ReactNode;
  if (manifestState.status === "loading") {
    content = (
      <>
        <p role="status" className="sr-only">
          Loading lesson
        </p>
        <div aria-hidden className="animate-pulse rounded-lg bg-card p-gutter shadow-card">
          <div className="mb-base h-5 w-40 rounded-xs bg-muted" />
          <div className="h-48 rounded-xs bg-muted" />
        </div>
      </>
    );
  } else if (manifestState.status === "error") {
    content = (
      <>
        <header>
          <BackLink />
        </header>
        <Card className="shadow-card ring-destructive/40">
          <CardContent className="flex flex-col items-start gap-base py-base">
            {/* Full-contrast text carries the message; the red ring and the
                warning glyph shape carry severity without failing AA. */}
            <h1 className="text-heading">
              <WarningCircle size={20} weight="fill" aria-hidden className="mr-1 inline align-[-0.2em]" />
              Couldn't load your course
            </h1>
            <Button
              variant="outline"
              size="lg"
              className="min-h-touch"
              onClick={manifestState.retry}
            >
              Retry
            </Button>
          </CardContent>
        </Card>
      </>
    );
  } else if (!lesson) {
    content = (
      <>
        <header>
          <BackLink />
        </header>
        <Card className="shadow-card">
          <CardContent className="flex flex-col gap-base py-gutter text-center">
            <h1 className="text-display">Lesson not found</h1>
            <p>This lesson does not exist in your course.</p>
          </CardContent>
        </Card>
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
  } else if (eyesFree) {
    // The transport is the ONLY thing on screen while audio plays.
    content = (
      <div className="grid flex-1 content-center">
        <TransportCard controller={player} />
      </div>
    );
  } else {
    const noun = lesson.kind === "phrases" ? "phrases" : "words";
    content = (
      <>
        <header>
          <BackLink />
        </header>

        <section aria-label="Lesson details" className="flex flex-col gap-base">
          <p className="text-muted-foreground">
            Lesson {lesson.index} of {manifestState.manifest.lessons.length}
          </p>
          <h1 className="text-display wrap-anywhere">{lesson.title}</h1>
          <p className="text-muted-foreground">
            {lesson.entries.length} {noun}, {formatDuration(lesson.durationSeconds)}
          </p>
        </section>

        <TransportCard controller={player} />

        {/* Hidden while playing: the eyes-free view shows nothing else. */}
        {player.state !== "playing" ? (
          <OfflineSaveNotice controller={offlineSave} />
        ) : null}

        <p className="text-center text-muted-foreground">
          Listen straight through. You review the phrases afterwards.
        </p>
      </>
    );
  }

  return (
    <main className="flex flex-1 flex-col gap-gutter pt-gutter">
      {content}
    </main>
  );
}

function BackLink() {
  return (
    <Link
      href="/"
      aria-label="Back to lessons"
      className="flex min-h-touch items-center self-start text-body text-accent underline"
    >
      Lessons
    </Link>
  );
}
