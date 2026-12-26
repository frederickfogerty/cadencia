import { useCallback, useEffect, useRef, useState } from "react";

import { backTarget } from "@/lib/current-word";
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
import { deviceAudioUrl } from "@/lib/sw-bridge";
import { lessonDownloadStatus, useDownloadsStore } from "@/stores/downloads-store";
import { useResumeStore } from "@/stores/resume-store";
import { useSettingsStore } from "@/stores/settings-store";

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
 *   already at the end, so re-opening goes to entry reveal, not a replay;
 * - picks ONE source per load, the copy saved on this device or the network
 *   (public/sw.js explains why they never mix), and when that source fails
 *   carries on from the other one at the same position.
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
  /** Learner-facing transport: pause, from the page or the lock screen. */
  pause: () => void;
  /** Reload the source and seek back to the last good position. */
  reload: () => void;
  /** Back to the start of the word (see backTarget); playing stays playing, paused stays paused. */
  skipBack: () => void;
  /** Go back to the start of the lesson and play from there. */
  restart: () => void;
  /** The position is still inside the spoken introduction. */
  inIntro: boolean;
  /** Go to the first word and play. */
  skipIntro: () => void;
}

interface UseLessonPlayerOptions {
  lessonId: string;
  /** Absolute web path of the lesson MP3 (manifest audioPath). */
  audioPath: string;
  /** Where the first word begins (manifest introSeconds). */
  introSeconds: number;
  /** Where each word begins, in order; keep the array stable. */
  wordStarts: readonly number[];
}

const TICK_MS = 1000;

type AudioSource = "device" | "network";

/** URL for a source, or null when that source is not available right now. */
function sourceUrl(source: AudioSource, audioPath: string): string | null {
  if (source === "network") return audioPath;
  const { lessons, savingPaths, failedPaths } = useDownloadsStore.getState();
  const status = lessonDownloadStatus(
    { lessons },
    savingPaths,
    failedPaths,
    audioPath,
  );
  return status === "ready" ? deviceAudioUrl(audioPath) : null;
}

/** Where a lesson begins: at the first word for learners who skip the intro. */
function startSeconds(introSeconds: number): number {
  return useSettingsStore.getState().skipIntroduction ? introSeconds : 0;
}

export function useLessonPlayer({
  lessonId,
  audioPath,
  introSeconds,
  wordStarts,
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

  // Source of the current load, and whether it already replaced a failed one.
  // One automatic switch per load the learner asked for, so two broken
  // sources end in the error state instead of alternating forever.
  const sourceRef = useRef<AudioSource>("network");
  const switchedRef = useRef(false);

  /** Point the element at the saved copy when there is one. */
  const loadPreferredSource = useCallback(() => {
    if (!audio) return;
    const deviceUrl = sourceUrl("device", audioPath);
    sourceRef.current = deviceUrl ? "device" : "network";
    switchedRef.current = false;
    audio.src = deviceUrl ?? audioPath;
    audio.load();
  }, [audio, audioPath]);

  const play = useCallback(() => {
    if (!audio) return;
    void audio.play().catch((error: unknown) => {
      // A pause() during load aborts the pending play() promise; that is not
      // a playback failure. Anything else surfaces through the machine.
      if ((error as DOMException)?.name === "AbortError") return;
      // The element's own error event reports this one, and may recover it.
      if (audio.error) return;
      dispatch({ type: "failed" });
    });
  }, [audio, dispatch]);

  // Tells a pause the learner asked for from one the system made: the lock
  // screen pauses while the document is hidden, and that is no interruption.
  const pauseRequestedRef = useRef(false);

  const pause = useCallback(() => {
    if (!audio || audio.paused) return;
    pauseRequestedRef.current = true;
    audio.pause(); // the DOM pause event drives the state change
  }, [audio]);

  const reload = useCallback(() => {
    if (!audio) return;
    // Seek target for the fresh load: wherever this attempt actually got to.
    // A load that broke before its seek still holds the position.
    const resumeFrom =
      pendingSeekRef.current ||
      (Number.isFinite(audio.currentTime) && audio.currentTime > 0
        ? audio.currentTime
        : (useResumeStore.getState().attempt?.positionSeconds ?? 0));
    pendingSeekRef.current = Math.max(0, resumeFrom);
    dispatch({ type: "retry" });
    loadPreferredSource();
  }, [audio, dispatch, loadPreferredSource]);

  const skipBack = useCallback(() => {
    if (!audio) return;
    // During a source switch the element reads 0 and the position is pending.
    const pending = pendingSeekRef.current;
    const target = backTarget(wordStarts, pending || audio.currentTime);
    if (pending > 0) pendingSeekRef.current = target;
    else audio.currentTime = target;
    setCurrentTime(target);
    useResumeStore.getState().savePosition(lessonId, target);
  }, [audio, lessonId, wordStarts]);

  const playFrom = useCallback(
    (positionSeconds: number) => {
      if (!audio) return;
      pendingSeekRef.current = 0;
      audio.currentTime = positionSeconds;
      setCurrentTime(positionSeconds);
      // Saved now, not on the next tick, so leaving at once keeps the change.
      useResumeStore.getState().savePosition(lessonId, positionSeconds);
      dispatch({ type: "restart" });
      play();
    },
    [audio, dispatch, lessonId, play],
  );

  const restart = useCallback(
    () => playFrom(startSeconds(introSeconds)),
    [introSeconds, playFrom],
  );
  const skipIntro = useCallback(
    () => playFrom(introSeconds),
    [introSeconds, playFrom],
  );

  useEffect(() => {
    // The manifest resolves asynchronously; until the real path arrives the
    // element stays silent (assigning an empty src would fire a bogus error).
    if (!audio || !audioPath) return;

    let lastProgressAt = Date.now();
    let lastPosition = 0;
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
      const requested = pauseRequestedRef.current;
      pauseRequestedRef.current = false;
      dispatch(
        document.hidden && !requested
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

    /** Continue from the other source; false when there is none to try. */
    const switchSource = (): boolean => {
      if (switchedRef.current) return false;
      const next = sourceRef.current === "device" ? "network" : "device";
      const url = sourceUrl(next, audioPath);
      if (!url) return false;

      const wasPlaying = !audio.paused;
      // A load that failed before its seek still has the target pending.
      pendingSeekRef.current = pendingSeekRef.current || audio.currentTime;
      sourceRef.current = next;
      switchedRef.current = true;
      lastProgressAt = Date.now();
      audio.src = url;
      audio.load();
      if (wasPlaying) play();
      return true;
    };

    const onError = () => {
      if (disposed) return;
      if (switchSource()) return;
      dispatch({ type: "failed" });
    };

    const onTimeUpdate = () => {
      // A fresh load reports 0 until its seek is applied; that is not where
      // the learner is.
      if (disposed || pendingSeekRef.current > 0) return;
      setCurrentTime(audio.currentTime);
      lastProgressAt = Date.now();
      lastPosition = audio.currentTime;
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
    pendingSeekRef.current = Math.max(
      startSeconds(introSeconds),
      previousAttempt?.lessonId === lessonId
        ? previousAttempt.positionSeconds
        : 0,
    );
    loadPreferredSource();

    // Watchdog + throttled persistence tick. Reads mutable locals so it can
    // be installed once instead of resubscribing with every state change.
    const tick = window.setInterval(() => {
      if (disposed || stateRef.current !== "playing") return;
      const now = Date.now();
      // On a locked phone the audio moves on while timeupdate events stop, so
      // the position itself counts as progress too.
      if (audio.currentTime !== lastPosition) {
        lastPosition = audio.currentTime;
        lastProgressAt = now;
      }
      if (now - lastProgressAt > STALL_TIMEOUT_MS) {
        dispatch({ type: "stalled" });
        return;
      }
      if (now - lastSaveAt >= POSITION_SAVE_INTERVAL_MS) {
        lastSaveAt = now;
        savePosition(pendingSeekRef.current || audio.currentTime);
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
          .savePosition(
            lessonId,
            pendingSeekRef.current ||
              (Number.isFinite(audio.currentTime) ? audio.currentTime : 0),
          );
      }
    };
  }, [
    audio,
    audioPath,
    dispatch,
    introSeconds,
    lessonId,
    loadPreferredSource,
    play,
  ]);

  return {
    state,
    currentTime,
    duration,
    announcement: PLAYER_ANNOUNCEMENT[state],
    play,
    pause,
    reload,
    skipBack,
    restart,
    inIntro: !(currentTime >= introSeconds),
    skipIntro,
  };
}
