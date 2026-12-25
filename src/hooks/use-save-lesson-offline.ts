import { useCallback, useEffect } from "react";
import { Capacitor } from "@capacitor/core";

import { requestLessonCache } from "@/lib/sw-bridge";
import {
  lessonDownloadStatus,
  useDownloadsStore,
  type DownloadStatus,
} from "@/stores/downloads-store";

/**
 * Cache-on-first-play seam (docs/PLAN.md P3): the moment a lesson's playback
 * starts, ask the service worker to store a complete copy while streaming
 * continues from the network. The registry entry appears only after the
 * worker confirms the full write; a failure surfaces as "failed" so the
 * player can offer an explicit retry. Playback itself never waits on this.
 *
 * Web only: the native app ships every lesson inside its bundle (ADR 0003), so
 * there is nothing to save and the status stays "idle".
 */

export interface OfflineSaveController {
  status: DownloadStatus;
  /** Explicit learner retry after a failed cache write. */
  retry: () => void;
}

interface UseSaveLessonOfflineOptions {
  lessonId: string;
  /** Absolute web path of the lesson MP3 (manifest audioPath). */
  audioPath: string;
  /** True once playback has started (this session) for this lesson. */
  playbackStarted: boolean;
}

export function useSaveLessonOffline({
  lessonId,
  audioPath,
  playbackStarted,
}: UseSaveLessonOfflineOptions): OfflineSaveController {
  const lessons = useDownloadsStore((s) => s.lessons);
  const savingPaths = useDownloadsStore((s) => s.savingPaths);
  const failedPaths = useDownloadsStore((s) => s.failedPaths);

  const status = audioPath
    ? lessonDownloadStatus({ lessons }, savingPaths, failedPaths, audioPath)
    : "idle";

  const beginSave = useCallback(() => {
    if (!audioPath || !lessonId) return;
    const store = useDownloadsStore.getState();
    // Already saved or already writing: nothing to do.
    if (
      Object.values(store.lessons).some((e) => e.audioPath === audioPath) ||
      store.savingPaths.has(audioPath)
    ) {
      return;
    }
    store.markSaving(audioPath);
    requestLessonCache(audioPath)
      .then((outcome) => {
        if (outcome === "cached") {
          useDownloadsStore.getState().markCached(lessonId, audioPath);
        } else {
          useDownloadsStore.getState().markFailed(audioPath);
        }
      })
      .catch(() => {
        // Worker unavailable/timeout: keep streaming; offer retry.
        useDownloadsStore.getState().markFailed(audioPath);
      });
  }, [audioPath, lessonId]);

  useEffect(() => {
    if (!playbackStarted || Capacitor.isNativePlatform()) return;
    if (status !== "idle") return;
    beginSave();
  }, [beginSave, playbackStarted, status]);

  return { status, retry: beginSave };
}
