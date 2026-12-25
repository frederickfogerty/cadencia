import { listCachedAudio, forgetCachedAudio } from "@/lib/sw-bridge";
import type { DownloadsData } from "@/stores/downloads-store";

/**
 * Destructive maintenance actions behind the settings screen (docs/PLAN.md
 * P3). Both are pure orchestration over injected dependencies so they can be
 * unit-tested without a DOM or a real service worker.
 */

export interface RemoveDownloadsDeps {
  /** Registry entries before removal (lesson id -> stored audio path). */
  registryLessons: DownloadsData["lessons"];
  removeRegistryEntries: (lessonIds: readonly string[]) => void;
  listCachedAudio?: () => Promise<string[]>;
  forgetCachedAudio?: (urls: readonly string[]) => Promise<void>;
}

/**
 * "Remove all downloads": purge every cached lesson audio (both what the
 * registry knows about AND anything the worker still holds that the registry
 * missed) and clear the registry. Learning progress is deliberately
 * untouched - downloads and progress are separate concerns.
 *
 * Returns how many distinct audio URLs were removed. A worker-listing failure
 * degrades to registry-only removal instead of blocking the learner.
 */
export async function removeAllDownloads(
  deps: RemoveDownloadsDeps,
): Promise<number> {
  const list = deps.listCachedAudio ?? listCachedAudio;
  const forget = deps.forgetCachedAudio ?? forgetCachedAudio;

  const registryPaths = Object.values(deps.registryLessons).map(
    (entry) => entry.audioPath,
  );
  const devicePaths = await list().catch(() => [] as string[]);
  const urls = [
    ...new Set([...registryPaths, ...devicePaths]).values(),
  ].filter(
    (url) => url.includes("/audio/lessons/") || url.includes("/audio/clips/"),
  );

  if (urls.length > 0) await forget(urls);
  deps.removeRegistryEntries(Object.keys(deps.registryLessons));
  return urls.length;
}

export interface ResetProgressDeps {
  /** Clears the learning-progress store (entries + lesson completions). */
  resetProgress: () => void;
  /** Clears the resume-attempt store so nothing stays resumable. */
  clearAttempt: () => void;
}

/**
 * "Reset learning progress": wipe BOTH on-device stores the lesson loop
 * writes (docs/PLAN.md P3 names progress + resume stores together).
 */
export function resetLearningProgress(deps: ResetProgressDeps): void {
  deps.resetProgress();
  deps.clearAttempt();
}
