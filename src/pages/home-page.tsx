import { useMemo } from "react";
import { Link } from "wouter";
import {
  ArrowCounterClockwise,
  Check,
  DownloadSimple,
  GearSix,
  Lock,
  MusicNotes,
  Play,
} from "@phosphor-icons/react";

import { RhythmArt } from "@/components/brand/rhythm-art";
import { Wordmark } from "@/components/brand/logo";
import { FunFactsBanner } from "@/components/fun-fact-banner";
import { LessonCover } from "@/components/lesson-cover";
import { LoadError } from "@/components/load-error";
import { buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useCourseManifest, type Lesson } from "@/lib/course";
import { formatDuration } from "@/lib/duration";
import { collectFacts } from "@/lib/facts";
import { featuredLesson } from "@/lib/featured-lesson";
import {
  deriveLessonStatuses,
  LESSON_STATUS_LABEL,
  type LessonStatus,
} from "@/lib/lesson-status";
import { splitLessonTitle } from "@/lib/lesson-title";
import { lessonCover } from "@/lib/rhythm";
import {
  metWords,
  nextSong,
  pickSongWords,
  songLesson,
  songLessonId,
} from "@/lib/song-lesson";
import { useSongCatalog, type SongCatalog } from "@/lib/songs";
import { cn } from "@/lib/utils";
import { useDownloadsStore } from "@/stores/downloads-store";
import { useProgressStore } from "@/stores/progress-store";
import { useResumeStore } from "@/stores/resume-store";
import { useSongsStore } from "@/stores/songs-store";

const ACTION_LABEL: Record<Exclude<LessonStatus, "locked">, string> = {
  current: "Start",
  resumable: "Resume",
  completed: "Practice again",
};

function lessonMeta(lesson: Lesson): string {
  const noun = lesson.kind === "phrases" ? "phrases" : "words";
  return `${lesson.entries.length} ${noun}, ${formatDuration(lesson.durationSeconds)}`;
}

/** Long song titles would run into the artwork or off a narrow poster. */
function fitsPosterType(name: string): boolean {
  return name.length <= 24 && name.split(" ").every((word) => word.length <= 9);
}

/** The sleeve of the lesson to play now, with the page's one primary action. */
function FeaturedLesson({
  lesson,
  status,
  position,
  href,
}: {
  lesson: Lesson;
  status: Exclude<LessonStatus, "locked">;
  /** "Lesson 2", or where else this lesson belongs. */
  position: string;
  href: string;
}) {
  const { sleeve, rhythm } = lessonCover(lesson.index);
  const { name } = splitLessonTitle(lesson.title);
  const posterType = fitsPosterType(name);
  const action = ACTION_LABEL[status];

  return (
    <Card
      sleeve={sleeve}
      className="relative isolate min-h-112 justify-between p-6 lg:min-h-poster lg:p-9"
    >
      <RhythmArt
        rhythm={rhythm}
        className="absolute -right-1/2 -bottom-1/12 -z-10 w-full max-w-140 sm:-right-28 sm:-bottom-24 lg:-bottom-1/12 lg:-right-1/3 lg:max-w-none"
      />
      <div className="flex flex-col gap-3">
        <h2
          className={cn(
            "font-display",
            posterType
              ? "max-w-[9ch] text-poster"
              : "max-w-[12ch] text-display",
          )}
        >
          {name}
        </h2>
        <p className={cn("font-semibold", !posterType && "max-w-60")}>
          {position}: {lessonMeta(lesson)}
        </p>
      </div>
      <Link
        href={href}
        aria-label={`${action} ${position.toLowerCase()}: ${lesson.title}`}
        className={cn(buttonVariants({ size: "lg" }), "self-start")}
      >
        {status === "resumable" ? (
          <ArrowCounterClockwise weight="bold" aria-hidden />
        ) : (
          <Play weight="fill" aria-hidden />
        )}
        {action}
      </Link>
    </Card>
  );
}

const STATUS_ICON: Record<LessonStatus, typeof Play> = {
  current: Play,
  resumable: ArrowCounterClockwise,
  completed: Check,
  locked: Lock,
};

/**
 * One row of the track list. Playable lessons are a single large link; locked
 * ones are plain text. State is always glyph plus words, never colour alone.
 */
function LessonRow({
  lesson,
  status,
  offlineReady,
}: {
  lesson: Lesson;
  status: LessonStatus;
  offlineReady: boolean;
}) {
  const { name } = splitLessonTitle(lesson.title);
  const StatusIcon = STATUS_ICON[status];
  const locked = status === "locked";

  const content = (
    <>
      <LessonCover index={lesson.index} />
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="text-heading wrap-break-word">
          {lesson.index}. {name}
        </span>
        <span className="text-label font-medium text-muted-foreground">
          {lessonMeta(lesson)}
        </span>
        {/* Locked rows cannot be played yet, so they have no offline state. */}
        {offlineReady && !locked ? (
          <span className="flex items-center gap-1 text-label text-muted-foreground">
            <DownloadSimple size={16} weight="bold" aria-hidden />
            Ready offline
          </span>
        ) : null}
      </span>
      <span className="flex shrink-0 flex-col items-center gap-1 text-label">
        <span
          className={cn(
            "grid size-9 place-items-center rounded-full",
            locked
              ? "text-muted-foreground"
              : "border-2 border-foreground transition-colors duration-(--duration-fast) group-hover:bg-foreground group-hover:text-background",
          )}
        >
          <StatusIcon size={18} weight={locked ? "fill" : "bold"} aria-hidden />
        </span>
        <span className={cn(locked && "text-muted-foreground")}>
          {status === "completed" ? "Done" : LESSON_STATUS_LABEL[status]}
        </span>
      </span>
    </>
  );

  const rowClass = "flex w-full items-center gap-4 py-4";

  return (
    <li className="border-b-2 border-border last:border-b-0">
      {locked ? (
        <div className={rowClass}>{content}</div>
      ) : (
        <Link
          href={`/lesson/${lesson.id}`}
          className={cn(rowClass, "group")}
        >
          {content}
        </Link>
      )}
    </li>
  );
}

/** The favourite songs, each a way into its next lesson. */
function YourSongs({
  catalog,
  favourites,
}: {
  catalog: SongCatalog;
  favourites: readonly string[];
}) {
  const entries = useProgressStore((s) => s.entries);
  const chosen = favourites.flatMap(
    (id) => catalog.songs.find((song) => song.id === id) ?? [],
  );

  return (
    <section aria-labelledby="songs-heading">
      <h2
        id="songs-heading"
        className="border-b-2 border-foreground pb-3 font-display text-title"
      >
        Your songs
      </h2>
      {chosen.length > 0 ? (
        <ul>
          {chosen.map((song) => (
            <li key={song.id} className="border-b-2 border-border">
              <Link
                href={`/songs/${song.id}`}
                className="group flex w-full items-center gap-4 py-4"
              >
                <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span lang="es" className="text-heading wrap-break-word">
                    {song.title}
                  </span>
                  <span className="text-label font-medium text-muted-foreground">
                    {song.artist}
                  </span>
                  <span className="text-label font-medium text-muted-foreground">
                    {metWords(song, entries)} of {song.words.length} words met
                  </span>
                </span>
                <span
                  aria-hidden
                  className="grid size-9 shrink-0 place-items-center rounded-full border-2 border-foreground transition-colors duration-(--duration-fast) group-hover:bg-foreground group-hover:text-background"
                >
                  <Play size={18} weight="bold" />
                </span>
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <p className="pt-4">
          Pick the salsa songs you love, and learn the words in them one song at
          a time.
        </p>
      )}
      <Link
        href="/songs"
        className={cn(buttonVariants({ variant: "outline" }), "mt-4")}
      >
        <MusicNotes weight="bold" aria-hidden />
        {chosen.length > 0 ? "Change your songs" : "Choose your songs"}
      </Link>
    </section>
  );
}

function HomeSkeleton() {
  return (
    <div aria-hidden className="grid animate-pulse gap-10 lg:grid-cols-2 lg:gap-14">
      <div className="h-112 rounded-3xl bg-foreground/10 lg:h-poster" />
      <div className="flex flex-col gap-8 pt-2">
        {[0, 1, 2].map((i) => (
          <div key={i} className="flex items-center gap-4">
            <div className="size-16 rounded-lg bg-foreground/10" />
            <div className="flex flex-1 flex-col gap-2">
              <div className="h-5 w-3/5 rounded-full bg-foreground/10" />
              <div className="h-4 w-2/5 rounded-full bg-foreground/10" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

/**
 * The next lesson from a favourite song, or the started one. The words of a
 * lesson that has not started are only a preview; opening it picks them again.
 */
function useSongLessonPreview(
  catalog: SongCatalog | null,
): { lesson: Lesson; started: boolean } | null {
  const { favourites, plan, completed } = useSongsStore();
  const entries = useProgressStore((s) => s.entries);
  const attemptId = useResumeStore((s) => s.attempt?.lessonId);

  return useMemo(() => {
    if (!catalog) return null;
    if (plan && attemptId === songLessonId(plan.number)) {
      const lesson = songLesson(catalog, plan);
      if (lesson) return { lesson, started: true };
    }
    const song = nextSong(catalog, favourites, entries);
    if (!song) return null;
    const lesson = songLesson(catalog, {
      number: completed + 1,
      songId: song.id,
      wordIds: pickSongWords(song, entries, new Date()),
    });
    return lesson && { lesson, started: false };
  }, [catalog, favourites, plan, completed, entries, attemptId]);
}

/**
 * Course home: the lesson to play now as a poster, then the favourite songs,
 * then the whole course as a track list, then the salsa fact. With favourite
 * songs the poster is a lesson made from one of them, unless a course lesson is
 * already under way. All of it is rendered from the generated
 * manifest and the on-device stores.
 */
export default function HomePage() {
  const manifestState = useCourseManifest();
  const lessonProgress = useProgressStore((s) => s.lessons);
  const attempt = useResumeStore((s) => s.attempt);
  const downloads = useDownloadsStore((s) => s.lessons);

  const lessons =
    manifestState.status === "ready" ? manifestState.manifest.lessons : null;

  const statuses = useMemo(
    () =>
      lessons
        ? deriveLessonStatuses(
            lessons.map((l) => l.id),
            lessonProgress,
            attempt?.lessonId ?? null,
          )
        : {},
    [lessons, lessonProgress, attempt],
  );

  const catalogState = useSongCatalog();
  const catalog =
    catalogState.status === "ready" ? catalogState.catalog : null;
  const favourites = useSongsStore((s) => s.favourites);
  const songPreview = useSongLessonPreview(catalog);
  // Without this the poster would show a course lesson first, then swap.
  const waitingForSongs =
    favourites.length > 0 && catalogState.status === "loading";

  const facts = useMemo(
    () =>
      manifestState.status === "ready"
        ? collectFacts(manifestState.manifest)
        : [],
    [manifestState],
  );

  // Audio paths the service worker has confirmed as fully cached.
  const downloadedPaths = useMemo(
    () => new Set(Object.values(downloads).map((entry) => entry.audioPath)),
    [downloads],
  );

  const featured = lessons
    ? featuredLesson(lessons, statuses, lessonProgress)
    : null;
  const featuredStatus = featured ? statuses[featured.id] : undefined;
  const songPoster = featuredStatus === "resumable" ? null : songPreview;
  const completedCount =
    lessons?.filter((l) => statuses[l.id] === "completed").length ?? 0;

  return (
    <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-4 pt-3 lg:gap-6 lg:pt-6 lg:pb-8">
      <header className="flex items-center justify-between gap-base">
        <h1>
          <Wordmark />
        </h1>
        <Link
          href="/settings"
          aria-label="Settings"
          className={cn(buttonVariants({ variant: "ghost", size: "icon" }), "-mr-2")}
        >
          <GearSix weight="bold" aria-hidden className="size-6" />
        </Link>
      </header>

      {/* Screen-reader-only load announcement; sighted users see the list. */}
      <p role="status" className="sr-only">
        {lessons ? `Course loaded: ${lessons.length} lessons` : ""}
      </p>

      {manifestState.status === "error" ? (
        <LoadError onRetry={manifestState.retry} />
      ) : null}
      {manifestState.status === "loading" || (lessons && waitingForSongs) ? <HomeSkeleton /> : null}

      {lessons && !waitingForSongs ? (
        <div className="grid gap-10 lg:grid-cols-2 lg:gap-14">
          {songPoster ? (
            <section aria-label="Play now" className="lg:sticky lg:top-6 lg:self-start">
              <FeaturedLesson
                lesson={songPoster.lesson}
                status={songPoster.started ? "resumable" : "current"}
                position={`Song lesson ${songPoster.lesson.index}`}
                href={`/songs/${songPoster.lesson.song!.id}`}
              />
            </section>
          ) : featured && featuredStatus && featuredStatus !== "locked" ? (
            <section aria-label="Play now" className="lg:sticky lg:top-6 lg:self-start">
              <FeaturedLesson
                lesson={featured}
                status={featuredStatus}
                position={`Lesson ${featured.index}`}
                href={`/lesson/${featured.id}`}
              />
            </section>
          ) : null}

          <div className="flex min-w-0 flex-col gap-10">
            {catalog ? (
              <YourSongs catalog={catalog} favourites={favourites} />
            ) : null}

            <section aria-labelledby="lessons-heading">
              <div className="flex items-baseline justify-between gap-base border-b-2 border-foreground pb-3">
                <h2 id="lessons-heading" className="font-display text-title">
                  Your course
                </h2>
                <p className="text-label">
                  {completedCount} of {lessons.length} done
                </p>
              </div>
              <ol>
                {lessons.map((lesson) => (
                  <LessonRow
                    key={lesson.id}
                    lesson={lesson}
                    status={statuses[lesson.id] ?? "locked"}
                    offlineReady={downloadedPaths.has(lesson.audioPath)}
                  />
                ))}
              </ol>
            </section>

            <FunFactsBanner facts={facts} />
          </div>
        </div>
      ) : null}
    </main>
  );
}
