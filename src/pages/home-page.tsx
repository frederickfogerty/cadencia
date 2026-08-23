import { useMemo } from "react";
import { Link } from "wouter";
import {
  ArrowCounterClockwise,
  CheckCircle,
  DownloadSimple,
  Lock,
  Play,
  WarningCircle,
  WifiHigh,
} from "@phosphor-icons/react";

import { FunFactsBanner } from "@/components/fun-fact-banner";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { useCourseManifest, type Lesson } from "@/lib/course";
import { formatDuration } from "@/lib/duration";
import { collectFacts } from "@/lib/facts";
import {
  deriveLessonStatuses,
  LESSON_STATUS_LABEL,
  type LessonStatus,
} from "@/lib/lesson-status";
import { cn } from "@/lib/utils";
import { useDownloadsStore } from "@/stores/downloads-store";
import { useProgressStore } from "@/stores/progress-store";
import { useResumeStore } from "@/stores/resume-store";

/**
 * One lesson row of the linear course. The action is the ONLY control here:
 * a link for playable states, an inert labelled control when locked.
 */
const STATUS_ICON: Record<LessonStatus, typeof Play> = {
  current: Play,
  resumable: ArrowCounterClockwise,
  completed: CheckCircle,
  locked: Lock,
};

function StatusBadge({ status }: { status: LessonStatus }) {
  const Icon = STATUS_ICON[status];
  return (
    <span className="inline-flex items-center gap-1 rounded-xs border border-border bg-background px-2 py-1 text-body leading-tight">
      <Icon size={16} weight="fill" aria-hidden className="shrink-0" />
      {LESSON_STATUS_LABEL[status]}
    </span>
  );
}

/**
 * Offline availability chip (docs/PLAN.md P3): glyph + text so the state
 * never rides on color alone. Entries exist only for lessons whose audio the
 * service worker has fully cached; everything else still streams.
 */
function OfflineChip({ ready }: { ready: boolean }) {
  return (
    <span className="inline-flex w-fit items-center gap-1 rounded-xs border border-border bg-background px-2 py-1 text-body leading-tight">
      {ready ? (
        <DownloadSimple size={16} weight="fill" aria-hidden className="shrink-0" />
      ) : (
        <WifiHigh size={16} aria-hidden className="shrink-0" />
      )}
      {ready ? "Ready offline" : "Streams online"}
    </span>
  );
}

/**
 * One lesson row of the linear course. The action is the ONLY control here:
 * a link for playable states, an inert labelled control when locked.
 */
function LessonListItem({
  lesson,
  status,
  offlineReady,
}: {
  lesson: Lesson;
  status: LessonStatus;
  offlineReady: boolean;
}) {
  const name = `Lesson ${lesson.index}: ${lesson.title}`;
  const entryLabel =
    lesson.kind === "phrases"
      ? `${lesson.entries.length} phrases`
      : `${lesson.entries.length} words`;

  const action =
    status === "locked" ? (
      <Button variant="outline" size="lg" className="min-h-touch" disabled>
        <Lock size={16} weight="fill" aria-hidden />
        Locked
      </Button>
    ) : (
      <Link
        href={`/lesson/${lesson.id}`}
        aria-label={`${status === "resumable" ? "Resume" : status === "completed" ? "Practice again" : "Start"} ${name}`}
        className={cn(
          buttonVariants({
            variant: status === "current" ? "default" : "outline",
            size: "lg",
          }),
          "min-h-touch gap-1.5 self-start",
        )}
      >
        {status === "resumable" ? (
          <ArrowCounterClockwise size={16} weight="fill" aria-hidden />
        ) : null}
        {status === "resumable" ? "Resume" : status === "completed" ? "Practice again" : "Start"}
      </Link>
    );

  return (
    <li>
<Card className={cn("shadow-card", status === "locked" && "opacity-70")}>
        <CardContent className="flex flex-wrap items-center justify-between gap-base">
          <div className="min-w-0 flex-1 basis-full xs:basis-auto">
            <p className="text-muted-foreground">Lesson {lesson.index}</p>
            <h3 className="text-heading wrap-anywhere">{lesson.title}</h3>
            <p className="text-muted-foreground">
              {entryLabel}, {formatDuration(lesson.durationSeconds)}
            </p>
            {/* Locked rows cannot be played yet: no download state to show. */}
            {status !== "locked" ? (
              <div className="mt-base">
                <OfflineChip ready={offlineReady} />
              </div>
            ) : null}
          </div>
          <div className="flex flex-col items-end gap-base xs:flex-row xs:items-center">
            {/* Locked needs no badge: the action button already says so. */}
            {status !== "locked" ? <StatusBadge status={status} /> : null}
            {action}
          </div>
        </CardContent>
      </Card>
    </li>
  );
}

/**
 * Course home: fun-facts banner + the single linear lesson list rendered from
 * the generated manifest, with per-lesson state driven by on-device stores.
 */
export default function HomePage() {
  const manifestState = useCourseManifest();
  const lessonProgress = useProgressStore((s) => s.lessons);
  const attempt = useResumeStore((s) => s.attempt);
  const downloads = useDownloadsStore((s) => s.lessons);

  const statuses = useMemo(() => {
    if (manifestState.status !== "ready") return {};
    return deriveLessonStatuses(
      manifestState.manifest.lessons.map((l) => l.id),
      lessonProgress,
      attempt?.lessonId ?? null,
    );
  }, [manifestState, lessonProgress, attempt]);

  const facts = useMemo(
    () => (manifestState.status === "ready" ? collectFacts(manifestState.manifest) : []),
    [manifestState],
  );

  // Audio paths confirmed cached by the worker -> offline-ready badges.
  const downloadedPaths = useMemo(() => {
    const paths = new Set<string>();
    for (const entry of Object.values(downloads)) paths.add(entry.audioPath);
    return paths;
  }, [downloads]);

  const completedCount =
    manifestState.status === "ready"
      ? manifestState.manifest.lessons.filter(
          (l) => statuses[l.id] === "completed",
        ).length
      : 0;

  return (
    <main className="flex flex-1 flex-col gap-gutter pt-gutter">
      <header className="flex items-center justify-between gap-base">
        <h1 className="text-display">Cadencia</h1>
        <Link
          href="/settings"
          className="flex min-h-touch items-center text-body text-accent underline"
        >
          Settings
        </Link>
      </header>

      {/* Screen-reader-only load announcement; sighted users see the list. */}
      <p role="status" className="sr-only">
        {manifestState.status === "ready"
          ? `Course loaded: ${manifestState.manifest.lessons.length} lessons`
          : ""}
      </p>

      {manifestState.status === "error" ? (
        <Card className="shadow-card ring-destructive/40">
          <CardContent className="flex flex-col items-start gap-base py-base">
            {/* Full-contrast text carries the message; the red ring and the
                warning glyph shape carry severity without failing AA. */}
            <h2 className="text-heading">
              <WarningCircle size={20} weight="fill" aria-hidden className="mr-1 inline align-[-0.2em]" />
              Couldn't load your course
            </h2>
            <p>Check your connection, then try again.</p>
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
      ) : null}

      {manifestState.status === "loading" ? (
        // Skeleton rows matching the final list shape.
        <div aria-hidden className="flex flex-col gap-base">
          {[0, 1, 2].map((i) => (
            <div key={i} className="animate-pulse rounded-lg bg-card p-base shadow-card">
              <div className="mb-base h-4 w-24 rounded-xs bg-muted" />
              <div className="mb-base h-5 w-3/4 rounded-xs bg-muted" />
              <div className="h-11 w-32 rounded-xs bg-muted" />
            </div>
          ))}
        </div>
      ) : null}

      {manifestState.status === "ready" ? (
        <>
          <FunFactsBanner facts={facts} />

          <section aria-labelledby="lessons-heading" className="flex flex-col gap-base">
            <div className="flex items-baseline justify-between gap-base">
              <h2 id="lessons-heading" className="text-heading">
                Your course
              </h2>
              <p className="text-muted-foreground">
                {completedCount} of {manifestState.manifest.lessons.length} done
              </p>
            </div>

            <ol className="flex flex-col gap-base">
              {manifestState.manifest.lessons.map((lesson) => (
                <LessonListItem
                  key={lesson.id}
                  lesson={lesson}
                  status={statuses[lesson.id] ?? "locked"}
                  offlineReady={downloadedPaths.has(lesson.audioPath)}
                />
              ))}
            </ol>
          </section>
        </>
      ) : null}
    </main>
  );
}
