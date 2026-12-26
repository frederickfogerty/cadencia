/**
 * Eyes-free player state machine (docs/PLAN.md P2).
 *
 * Explicit states (the only values of PlayerStateName): loading -> ready ->
 * playing -> paused -> interrupted -> error -> completed. The table below is
 * the single source of truth; the audio hook (src/hooks/use-lesson-player.ts)
 * maps DOM events onto these events:
 *
 *   loadedmetadata            -> loaded            (loading -> ready)
 *   play                       -> playbackStarted   (ready/paused/interrupted -> playing)
 *   playing (buffering done or -> playbackStarted   (same transition; a stalled
 *    stall auto-recovery)                            stream that recovers fires
 *                                                    only `playing`, not `play`)
 *   pause (document visible)   -> userPaused        (playing -> paused)
 *   pause (document hidden)    -> pausedWhileHidden (playing -> interrupted; the
 *                                                   app was backgrounded mid-play;
 *                                                   a pause the learner asked for
 *                                                   on the lock screen is a
 *                                                   userPaused)
 *   ended (near duration)      -> ended {atEnd}     (-> completed; completion IS
 *                                                   the audio 'ended' event)
 *   ended (before the end)     -> ended {atEnd}     (-> interrupted; audio ended
 *                                                   unexpectedly)
 *   error                      -> failed            (-> error)
 *   no timeupdate for 5s while playing -> stalled   (-> interrupted; playback stalled)
 *   learner taps Reload/Retry  -> retry             (error/interrupted -> loading;
 *                                                   reload + seek to the saved
 *                                                   position, then play again)
 *   learner taps Start again   -> restart           (completed -> ready; any other
 *                                                   state already accepts the
 *                                                   play() that follows)
 *
 * An interruption that left the element healthy (backgrounding pause) is
 * recovered with a plain play() instead: playbackStarted maps
 * interrupted -> playing directly, so no reload is needed.
 *
 * `document.hidden` is deliberately the backgrounding signal: platforms that
 * keep playing while hidden never fire `pause`, so playback continues there;
 * iOS pauses on backgrounding, which surfaces as pause-while-hidden.
 */

export const COMPLETION_EPSILON_SECONDS = 0.5;
export const STALL_TIMEOUT_MS = 5000;
/** How often the player persists the resume pointer position while playing. */
export const POSITION_SAVE_INTERVAL_MS = 5000;

/** How far the player's back control jumps where no word has begun. */
export const SKIP_BACK_SECONDS = 10;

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
  | { type: "retry" }
  | { type: "restart" };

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
    case "restart":
      return state === "completed" ? "ready" : state;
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

/**
 * True when a playback position is at (or within the completion epsilon of)
 * the end of the track. Used in two places:
 * - the DOM `ended` handler decides completed vs interrupted;
 * - after a reload, the restored resume pointer is compared against the
 *   freshly-known duration so an attempt whose audio already finished lands
 *   straight in `completed` (entry reveal) instead of asking for a replay.
 * Unknown durations never count as near-end.
 */
export function isNearEnd(
  positionSeconds: number,
  durationSeconds: number,
): boolean {
  if (!Number.isFinite(positionSeconds) || !Number.isFinite(durationSeconds)) {
    return false;
  }
  if (durationSeconds <= 0) return false;
  return durationSeconds - positionSeconds <= COMPLETION_EPSILON_SECONDS;
}

/** mm:ss clock; "--:--" while duration is unknown. */
export function formatClock(seconds: number): string {
  if (!Number.isFinite(seconds)) return "--:--";
  const total = Math.max(0, Math.floor(seconds));
  const minutes = Math.floor(total / 60);
  const secs = String(total % 60).padStart(2, "0");
  return `${minutes}:${secs}`;
}
