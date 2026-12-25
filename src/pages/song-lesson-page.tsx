import { useEffect, useMemo, useState } from "react";
import { Link, useParams } from "wouter";

import { BackButton } from "@/components/back-button";
import { LessonLoop } from "@/components/lesson/lesson-loop";
import { LessonSkeleton } from "@/components/lesson/lesson-skeleton";
import { LoadError } from "@/components/load-error";
import { buttonVariants } from "@/components/ui/button";
import { useSongLessonAudio } from "@/hooks/use-song-lesson-audio";
import type { Lesson } from "@/lib/course";
import {
  pickSongWords,
  shuffled,
  songLesson,
  songLessonId,
} from "@/lib/song-lesson";
import { useSongCatalog, type SongCatalog } from "@/lib/songs";
import { useProgressStore } from "@/stores/progress-store";
import { useResumeStore } from "@/stores/resume-store";
import { useSongsStore } from "@/stores/songs-store";

/**
 * The lesson to open for a song: the started one with its words unchanged, or
 * else a fresh choice from today's progress. Null for an unknown song.
 */
function openSongLesson(catalog: SongCatalog, songId: string): Lesson | null {
  const { plan, planLesson } = useSongsStore.getState();
  const attempt = useResumeStore.getState().attempt;
  if (plan && attempt?.lessonId === songLessonId(plan.number)) {
    const started = songLesson(catalog, plan);
    if (started && plan.songId === songId) return started;
    // Another song was under way under the same lesson number.
    useResumeStore.getState().clearAttempt();
  }
  const song = catalog.songs.find(({ id }) => id === songId);
  if (!song) return null;
  const { entries } = useProgressStore.getState();
  planLesson(song.id, shuffled(pickSongWords(song, entries, new Date())));
  return songLesson(catalog, useSongsStore.getState().plan!);
}

/** /songs/:id - a lesson made on the device from one song. */
export default function SongLessonPage() {
  const songId = useParams<{ id: string }>().id ?? "";
  const catalogState = useSongCatalog();
  const catalog =
    catalogState.status === "ready" ? catalogState.catalog : null;

  // Chosen once per visit: grading clears the plan while its result shows.
  const [lesson, setLesson] = useState<Lesson | null>(null);
  const [opened, setOpened] = useState(false);
  useEffect(() => {
    if (!catalog) return;
    setLesson(openSongLesson(catalog, songId));
    setOpened(true);
  }, [catalog, songId]);

  const audio = useSongLessonAudio(catalog, lesson);
  const url = audio.status === "ready" ? audio.url : null;
  const playable = useMemo(
    () => (lesson && url ? { ...lesson, audioPath: url } : null),
    [lesson, url],
  );

  const retry =
    catalogState.status === "error"
      ? catalogState.retry
      : audio.status === "error"
        ? audio.retry
        : null;

  let content: React.ReactNode;
  if (retry) {
    content = (
      <>
        <header>
          <BackButton />
        </header>
        <LoadError headingLevel="h1" title="Couldn't load your lesson" onRetry={retry} />
      </>
    );
  } else if (opened && !lesson) {
    content = (
      <>
        <header>
          <BackButton />
        </header>
        <div className="flex flex-1 flex-col items-center justify-center gap-6 pb-gutter text-center">
          <h1 className="font-display text-display">Song not found</h1>
          <Link href="/songs" className={buttonVariants({ size: "lg" })}>
            Choose your songs
          </Link>
        </div>
      </>
    );
  } else if (playable) {
    content = (
      <LessonLoop
        key={playable.id}
        lesson={playable}
        position={`Song lesson ${playable.index}`}
        saveOffline={false}
        onGraded={() => useSongsStore.getState().completeLesson()}
      />
    );
  } else {
    content = <LessonSkeleton />;
  }

  return <main className="flex flex-1 flex-col pt-3">{content}</main>;
}
