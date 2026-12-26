import { useEffect } from "react";

import type { LessonPlayerController } from "@/hooks/use-lesson-player";
import { mediaControls } from "@/lib/media-controls";
import type { PlayerStateName } from "@/lib/player-state";

const ACTIVE_STATES: ReadonlySet<PlayerStateName> = new Set([
  "playing",
  "paused",
  "interrupted",
]);

/**
 * Shows the lesson on the lock screen and in the system media controls, and
 * connects their buttons to the player: play, pause and back to the start of
 * the word, the same choices as on the page. There is no skip forward and no seek bar
 * handler, because a lesson is meant to be heard straight through.
 */
export function useLockScreenControls({
  title,
  artist,
  controller,
}: {
  /** Lesson name; empty until the course has loaded. */
  title: string;
  artist: string;
  controller: Pick<
    LessonPlayerController,
    "state" | "play" | "pause" | "skipBack"
  >;
}): void {
  const { state, play, pause, skipBack } = controller;
  const active = title !== "" && ACTIVE_STATES.has(state);
  const playing = state === "playing";

  useEffect(() => {
    if (!active) return;
    mediaControls().show({ title, artist, play, pause, skipBack });
    return () => mediaControls().clear();
  }, [active, artist, pause, play, skipBack, title]);

  // Runs again whenever the controls above were shown anew.
  useEffect(() => {
    if (active) mediaControls().setPlaying(playing);
  }, [active, artist, pause, play, playing, skipBack, title]);
}
