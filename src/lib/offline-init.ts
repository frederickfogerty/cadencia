import { Capacitor } from "@capacitor/core";

import {
  listCachedAudio,
  onServiceWorkerReplaced,
  registerServiceWorker,
} from "@/lib/sw-bridge";
import { useDownloadsStore } from "@/stores/downloads-store";

/**
 * Startup offline support (docs/PLAN.md P3): register the hand-written
 * service worker, then reconcile the persisted downloads registry with the
 * worker's actual audio cache. Prune-only reconciliation keeps home badges
 * honest after a deploy's version-bump cleanup or cleared browser data:
 * entries whose audio is gone disappear; nothing is ever claimed available
 * without a confirmed cache write behind it.
 *
 * Reconciles again when an updated worker takes over: it purges the previous
 * version's audio, and a lesson still marked as saved would never be re-saved.
 *
 * Production-only by design: registering in dev would serve stale hashed
 * assets from the shell cache across HMR rebuilds.
 *
 * Web only: the native app serves its own bundle, so a worker would add
 * nothing on iOS and could serve files from an older app version on Android.
 */
export async function initOfflineSupport(): Promise<void> {
  if (Capacitor.isNativePlatform()) return;
  const registration = await registerServiceWorker();
  if (!registration) return;
  onServiceWorkerReplaced(() => void pruneDownloads());
  await pruneDownloads();
}

async function pruneDownloads(): Promise<void> {
  const cachedUrls = await listCachedAudio().catch(() => null);
  if (cachedUrls) useDownloadsStore.getState().pruneToCachedUrls(cachedUrls);
}
