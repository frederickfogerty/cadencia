import { useCallback, useEffect, useState } from "react";

import type { Lesson } from "@/lib/course";
import { buildLessonAudio } from "@/lib/song-audio";
import type { SongCatalog } from "@/lib/songs";

export type SongLessonAudio =
  | { status: "loading" }
  | { status: "ready"; url: string }
  | { status: "error"; retry: () => void };

/** The lesson's joined audio as an object URL, released on unmount. */
export function useSongLessonAudio(
  catalog: SongCatalog | null,
  lesson: Lesson | null,
): SongLessonAudio {
  const [state, setState] = useState<SongLessonAudio>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);
  const retry = useCallback(() => setAttempt((n) => n + 1), []);

  useEffect(() => {
    if (!catalog || !lesson?.song) return;
    let disposed = false;
    let url: string | null = null;
    setState({ status: "loading" });
    buildLessonAudio(
      catalog.timing,
      lesson.song.id,
      lesson.entries.map((entry) => entry.id),
    )
      .then((audio) => {
        if (disposed) return;
        url = URL.createObjectURL(audio);
        setState({ status: "ready", url });
      })
      .catch(() => {
        if (!disposed) setState({ status: "error", retry });
      });
    return () => {
      disposed = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [catalog, lesson, attempt, retry]);

  return state;
}
