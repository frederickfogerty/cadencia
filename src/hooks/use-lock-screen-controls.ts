import { useEffect } from "react";

import type { LessonPlayerController } from "@/hooks/use-lesson-player";
import type { PlayerStateName } from "@/lib/player-state";

const ACTIVE_STATES: ReadonlySet<PlayerStateName> = new Set([
  "playing",
  "paused",
  "interrupted",
]);

function setHandler(
  action: MediaSessionAction,
  handler: (() => void) | null,
): void {
  try {
    navigator.mediaSession.setActionHandler(action, handler);
  } catch {
    // This browser does not know the action; the other buttons still work.
  }
}

/**
 * Shows the lesson on the lock screen and in the system media controls, and
 * connects their buttons to the player: play, pause and back 10 seconds, the
 * same choices as on the page. There is no skip forward and no seek bar
 * handler, because a lesson is meant to be heard straight through.
 *
 * Browsers without the Media Session API keep playing without these controls.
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

  useEffect(() => {
    if (!active || !("mediaSession" in navigator)) return;
    const { mediaSession } = navigator;

    mediaSession.metadata = new MediaMetadata({
      title,
      artist,
      album: "Cadencia",
      artwork: [
        { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
      ],
    });
    setHandler("play", play);
    setHandler("pause", pause);
    setHandler("seekbackward", skipBack);

    return () => {
      mediaSession.metadata = null;
      mediaSession.playbackState = "none";
      setHandler("play", null);
      setHandler("pause", null);
      setHandler("seekbackward", null);
    };
  }, [active, artist, pause, play, skipBack, title]);

  useEffect(() => {
    if (!active || !("mediaSession" in navigator)) return;
    navigator.mediaSession.playbackState =
      state === "playing" ? "playing" : "paused";
  }, [active, state]);
}
