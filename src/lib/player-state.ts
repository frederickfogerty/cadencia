/**
 * Eyes-free player state machine (docs/PLAN.md P2).
 *
 * Explicit states: loading -> ready -> playing -> paused -> interrupted ->
 * error -> retry -> completed. The table below is the single source of truth;
 * the audio hook (src/hooks/use-lesson-player.ts) maps DOM events onto these
 * events:
 *
 *   loadedmetadata            -> loaded            (loading -> ready)
 *   play                       -> playbackStarted   (ready/paused/interrupted -> playing)
 *   pause (document visible)   -> userPaused        (playing -> paused)
 *   pause (document hidden)    -> pausedWhileHidden (playing -> interrupted; the
 *                                                   app was backgrounded mid-play)
 *   ended (near duration)      -> ended {atEnd}     (-> completed; completion IS
 *                                                   the audio 'ended' event)
 *   ended (before the end)     -> ended {atEnd}     (-> interrupted; audio ended
 *                                                   unexpectedly)
 *   error                      -> failed            (-> error)
 *   no timeupdate for 5s while playing -> stalled   (-> interrupted; playback stalled)
 *   learner taps Resume/Retry  -> retry             (error/interrupted -> loading)
 *
 * `document.hidden` is deliberately the backgrounding signal: platforms that
 * keep playing while hidden never fire `pause`, so playback continues there;
 * iOS pauses on backgrounding, which surfaces as pause-while-hidden.
 */

export const COMPLETION_EPSILON_SECONDS = 0.5;
export const STALL_TIMEOUT_MS = 5000;
/** How often the player persists the resume pointer position while playing. */
export const POSITION_SAVE_INTERVAL_MS = 5000;

export type PlayerStateName =
  | "loading"
  | "ready"
  | "playing"
  | "paused"
  | "interrupted"
  | "error"
  | "completed";

export type PlayerEvent =
  | { type: "loaded" }
  | { type: "playbackStarted" }
  | { type: "userPaused" }
  | { type: "pausedWhileHidden" }
  | { type: "stalled" }
  | { type: "ended"; atEnd: boolean }
  | { type: "failed" }
  | { type: "retry" };

export function transitionPlayer(
  state: PlayerStateName,
  event: PlayerEvent,
): PlayerStateName {
  switch (event.type) {
    case "loaded":
      return state === "loading" ? "ready" : state;
    case "playbackStarted":
      return state === "ready" ||
          state === "paused" ||
          state === "interrupted"
        ? "playing"
        : state;
    case "userPaused":
      return state === "playing" ? "paused" : state;
    case "pausedWhileHidden":
      return state === "playing" ? "interrupted" : state;
    case "stalled":
      return state === "playing" ? "interrupted" : state;
    case "ended":
      if (state !== "ready" && state !== "playing" && state !== "paused" && state !== "interrupted") {
        return state;
      }
      return event.atEnd ? "completed" : "interrupted";
    case "failed":
      return state === "completed" ? state : "error";
    case "retry":
      return state === "error" || state === "interrupted" ? "loading" : state;
  }
}

/** Screen-reader announcement per state (rendered in a polite live region). */
export const PLAYER_ANNOUNCEMENT: Record<PlayerStateName, string> = {
  loading: "Loading lesson audio",
  ready: "Ready to play",
  playing: "Playing",
  paused: "Paused",
  interrupted: "Playback interrupted. You can resume.",
  error: "Audio unavailable. You can retry.",
  completed: "Lesson complete",
};

/** Visible status label per state (paired with an icon: never color alone). */
export const PLAYER_STATUS_LABEL: Record<PlayerStateName, string> = {
  loading: "Loading",
  ready: "Ready",
  playing: "Playing",
  paused: "Paused",
  interrupted: "Interrupted",
  error: "Audio error",
  completed: "Complete",
};

/** mm:ss clock; "--:--" while duration is unknown. */
export function formatClock(seconds: number): string {
  if (!Number.isFinite(seconds)) return "--:--";
  const total = Math.max(0, Math.floor(seconds));
  const minutes = Math.floor(total / 60);
  const secs = String(total % 60).padStart(2, "0");
  return `${minutes}:${secs}`;
}
