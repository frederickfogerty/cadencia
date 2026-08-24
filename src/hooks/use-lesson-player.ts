import { useCallback, useEffect, useRef, useState } from "react";

import {
  COMPLETION_EPSILON_SECONDS,
  PLAYER_ANNOUNCEMENT,
  POSITION_SAVE_INTERVAL_MS,
  STALL_TIMEOUT_MS,
  isNearEnd,
  transitionPlayer,
  type PlayerEvent,
  type PlayerStateName,
} from "@/lib/player-state";
import { useResumeStore } from "@/stores/resume-store";

/**
 * React seam between an <audio> element and the eyes-free player state
 * machine (src/lib/player-state.ts — read its header for the full DOM-event
 * mapping). This hook owns ONLY playback mechanics:
 *
 * - maps DOM audio events onto PlayerEvents (single dispatch point);
 * - runs the stall watchdog (no timeupdate for STALL_TIMEOUT_MS while
 *   playing -> interrupted);
 * - splits `pause` on document.hidden into userPaused / pausedWhileHidden;
 * - persists the resume pointer: startAttempt on first play, throttled
 *   saves while playing, immediate saves on pause/end/error. It NEVER calls
 *   clearAttempt — that happens only when grading is submitted;
 * - restores a saved position after a reload (seek applied once metadata
 *   is loaded) and lands straight in `completed` when the attempt was
 *   already at the end, so re-opening goes to entry reveal, not a replay.
 */
export interface LessonPlayerController {
  state: PlayerStateName;
  /** Seconds elapsed; NaN until timeupdate fires. */
  currentTime: number;
  /** Seconds; NaN until metadata is loaded. */
  duration: number;
  /** Polite live-region text for the current state. */
  announcement: string;
  /** Learner-facing transport: continue playback (ready/paused/interrupted). */
  play: () => void;
  /** Learner-facing transport: pause (visible tap only). */
  pause: () => void;
  /** Reload the source and seek back to the last good position. */
  reload: () => void;
}

interface UseLessonPlayerOptions {
  lessonId: string;
  /** Absolute web path of the lesson MP3 (manifest audioPath). */
  audioPath: string;
}

const TICK_MS = 1000;

export function useLessonPlayer({
  lessonId,
  audioPath,
}: UseLessonPlayerOptions): LessonPlayerController {
  const [state, setState] = useState<PlayerStateName>("loading");
  const [currentTime, setCurrentTime] = useState(Number.NaN);
  const [duration, setDuration] = useState(Number.NaN);

  const stateRef = useRef<PlayerStateName>("loading");

  const dispatch = useCallback((event: PlayerEvent) => {
    setState((prev) => {
      const next = transitionPlayer(prev, event);
      stateRef.current = next;
      return next;
    });
  }, []);

  // Lazily created once per mounted lesson; never rendered into the DOM
  // (playback works detached and keeps the tree free of media internals).
  const audioRef = useRef<HTMLAudioElement | null>(null);
  if (audioRef.current === null && typeof Audio !== "undefined") {
    const element = new Audio();
    element.preload = "metadata";
    audioRef.current = element;
  }
  const audio = audioRef.current;

  // Seek to apply on the next loadedmetadata (restore-after-reload or the
  // reload affordance). Consumed exactly once per load.
  const pendingSeekRef = useRef(0);

  const play = useCallback(() => {
    if (!audio) return;
    void audio.play().catch((error: unknown) => {
      // A pause() during load aborts the pending play() promise; that is not
      // a playback failure. Anything else surfaces through the machine.
      if ((error as DOMException)?.name === "AbortError") return;
      dispatch({ type: "failed" });
    });
  }, [audio, dispatch]);

  const pause = useCallback(() => {
    audio?.pause(); // the DOM pause event drives the state change
  }, [audio]);

  const reload = useCallback(() => {
    if (!audio) return;
    // Seek target for the fresh load: wherever this attempt actually got to.
    const resumeFrom =
      Number.isFinite(audio.currentTime) && audio.currentTime > 0
        ? audio.currentTime
        : (useResumeStore.getState().attempt?.positionSeconds ?? 0);
    pendingSeekRef.current = Math.max(0, resumeFrom);
    dispatch({ type: "retry" });
    audio.load();
  }, [audio, dispatch]);

  useEffect(() => {
    // The manifest resolves asynchronously; until the real path arrives the
    // element stays silent (assigning an empty src would fire a bogus error).
    if (!audio || !audioPath) return;

    let lastProgressAt = Date.now();
    let lastSaveAt = Date.now();
    let disposed = false;

    const savePosition = (positionSeconds: number) => {
      useResumeStore.getState().savePosition(lessonId, positionSeconds);
    };

    const onLoadedMetadata = () => {
      if (disposed) return;
      setDuration(audio.duration);
      const seek = pendingSeekRef.current;
      pendingSeekRef.current = 0;
      if (seek > 0 && Number.isFinite(audio.duration)) {
        try {
          audio.currentTime = Math.min(
            seek,
            Math.max(0, audio.duration - COMPLETION_EPSILON_SECONDS),
          );
        } catch {
          // Unseekable stream: fall through and play from the start.
        }
      }
      dispatch({ type: "loaded" });
      // An attempt whose audio already finished resumes straight into the
      // entry reveal instead of demanding a replay of the whole lesson.
      if (isNearEnd(seek, audio.duration)) {
        savePosition(audio.duration);
        dispatch({ type: "ended", atEnd: true });
      }
    };

    const onPlay = () => {
      if (disposed) return;
      lastProgressAt = Date.now();
      dispatch({ type: "playbackStarted" });
      // Bookkeeping only (resume store): first play registers the attempt;
      // an existing pointer for THIS lesson keeps its saved position.
      const existing = useResumeStore.getState().attempt;
      if (existing?.lessonId !== lessonId) {
        useResumeStore.getState().startAttempt(lessonId);
      }
    };

    // Browsers fire `playing` (not `play`) when a stalled stream
    // auto-recovers, so the machine would otherwise sit in `interrupted`
    // while audio is audibly playing and Resume would be a no-op. The
    // transition (interrupted -> playing) is already legal; this is the
    // same dispatch with the same bookkeeping, so both handlers share
    // one body.
    const onPlaying = onPlay;

    const onPause = () => {
      if (disposed) return;
      dispatch(
        document.hidden
          ? { type: "pausedWhileHidden" }
          : { type: "userPaused" },
      );
      savePosition(audio.currentTime);
    };

    const onEnded = () => {
      if (disposed) return;
      const atEnd = isNearEnd(audio.currentTime, audio.duration);
      dispatch({ type: "ended", atEnd });
      savePosition(atEnd ? audio.duration : audio.currentTime);
    };

    const onError = () => {
      if (disposed) return;
      dispatch({ type: "failed" });
    };

    const onTimeUpdate = () => {
      if (disposed) return;
      setCurrentTime(audio.currentTime);
      lastProgressAt = Date.now();
    };

    audio.addEventListener("loadedmetadata", onLoadedMetadata);
    audio.addEventListener("play", onPlay);
    audio.addEventListener("playing", onPlaying);
    audio.addEventListener("pause", onPause);
    audio.addEventListener("ended", onEnded);
    audio.addEventListener("error", onError);
    audio.addEventListener("timeupdate", onTimeUpdate);

    // Restore path: seed the seek BEFORE assigning src so the very first
    // load already targets the saved position.
    const previousAttempt = useResumeStore.getState().attempt;
    pendingSeekRef.current =
      previousAttempt?.lessonId === lessonId
        ? Math.max(0, previousAttempt.positionSeconds)
        : 0;
    audio.src = audioPath;
    audio.load();

    // Watchdog + throttled persistence tick. Reads mutable locals so it can
    // be installed once instead of resubscribing with every state change.
    const tick = window.setInterval(() => {
      if (disposed || stateRef.current !== "playing") return;
      const now = Date.now();
      if (now - lastProgressAt > STALL_TIMEOUT_MS) {
        dispatch({ type: "stalled" });
        return;
      }
      if (now - lastSaveAt >= POSITION_SAVE_INTERVAL_MS) {
        lastSaveAt = now;
        savePosition(audio.currentTime);
      }
    }, TICK_MS);

    return () => {
      disposed = true;
      window.clearInterval(tick);
      audio.removeEventListener("loadedmetadata", onLoadedMetadata);
      audio.removeEventListener("play", onPlay);
      audio.removeEventListener("playing", onPlaying);
      audio.removeEventListener("pause", onPause);
      audio.removeEventListener("ended", onEnded);
      audio.removeEventListener("error", onError);
      audio.removeEventListener("timeupdate", onTimeUpdate);
      // Leaving mid-attempt keeps it resumable: stop sound, persist position.
      if (!audio.paused) audio.pause();
      if (
        stateRef.current === "playing" ||
        stateRef.current === "paused" ||
        stateRef.current === "interrupted"
      ) {
        useResumeStore
          .getState()
          .savePosition(lessonId, Number.isFinite(audio.currentTime)
            ? audio.currentTime
            : 0);
      }
    };
  }, [audio, audioPath, dispatch, lessonId]);

  return {
    state,
    currentTime,
    duration,
    announcement: PLAYER_ANNOUNCEMENT[state],
    play,
    pause,
    reload,
  };
}
