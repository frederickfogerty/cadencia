/**
 * Typed client seam between the app and the hand-written service worker
 * (public/sw.js - read its header for the caching design). Every worker
 * contact funnels through here so components stay DOM-only and the literal
 * message protocol lives in exactly two mirrored places.
 *
 * Failure posture: every call degrades to a rejected promise (or null
 * registration) instead of throwing at import/startup time. Callers decide
 * the UX - e.g. the player keeps streaming from the network when offline
 * support is unavailable, per docs/PLAN.md P3.
 */

const SW_PATH = "/sw.js";

/** Generous ceiling for a ~2.5MB lesson over a slow connection. */
const REQUEST_TIMEOUT_MS = 90_000;

/** Mirror of MSG_TYPES in public/sw.js. */
export const WORKER_MSG_TYPES = {
  cacheAudio: "cadencia:cache-audio",
  audioCached: "cadencia:audio-cached",
  audioCacheFailed: "cadencia:audio-cache-failed",
  forgetAudio: "cadencia:forget-audio",
  audioForgotten: "cadencia:audio-forgotten",
  listCachedAudio: "cadencia:list-cached-audio",
  cachedAudioList: "cadencia:cached-audio-list",
} as const;

/** Mirror of DEVICE_AUDIO_QUERY in public/sw.js. */
export const DEVICE_AUDIO_QUERY = "?source=device";

/**
 * URL that plays the stored copy of a lesson, or null when this page has no
 * worker to answer it. Use it only for lessons in the downloads registry.
 */
export function deviceAudioUrl(audioPath: string): string | null {
  if (!isServiceWorkerSupported()) return null;
  if (!navigator.serviceWorker.controller) return null;
  return audioPath + DEVICE_AUDIO_QUERY;
}

type WorkerReply =
  | {
      type: typeof WORKER_MSG_TYPES.audioCached;
      id: number;
      url: string;
      alreadyCached: boolean;
      bytes: number | null;
    }
  | {
      type: typeof WORKER_MSG_TYPES.audioCacheFailed;
      id: number;
      url: string;
      reason: string;
    }
  | {
      type: typeof WORKER_MSG_TYPES.audioForgotten;
      id: number;
      forgotten: number;
    }
  | {
      type: typeof WORKER_MSG_TYPES.cachedAudioList;
      id: number;
      urls: string[];
    };

let nextMessageId = 1;

let registrationPromise: Promise<ServiceWorkerRegistration | null> | null =
  null;

/** True when this browser can ever have offline lesson downloads. */
export function isServiceWorkerSupported(): boolean {
  return (
    typeof navigator !== "undefined" && "serviceWorker" in navigator
  );
}

/**
 * Register public/sw.js and resolve once it is active (clients.claim() makes
 * it control this page even on first load). Resolves null when unsupported or
 * failed - never throws. Memoised only across SUCCESS: a failed registration
 * resets the memo so a later call (e.g. after the network recovers) retries
 * instead of permanently disabling offline bridging.
 */
export function registerServiceWorker(): Promise<ServiceWorkerRegistration | null> {
  if (!isServiceWorkerSupported()) return Promise.resolve(null);
  registrationPromise ??= navigator.serviceWorker
    .register(SW_PATH) // scope defaults to the script directory root "/"
    .then((registration) => navigator.serviceWorker.ready.then(() => registration))
    .catch((error: unknown) => {
      console.warn("Cadencia: service worker unavailable", error);
      registrationPromise = null; // retry on the next call; do not memoise failure
      return null;
    });
  return registrationPromise;
}

/** Run a callback whenever a new worker version takes control of this page. */
export function onServiceWorkerReplaced(callback: () => void): void {
  if (!isServiceWorkerSupported()) return;
  navigator.serviceWorker.addEventListener("controllerchange", callback);
}

function withTimeout<T>(promise: Promise<T>, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error(`Cadencia SW: ${label} timed out`)),
      REQUEST_TIMEOUT_MS,
    );
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

/**
 * One correlated request/response round-trip over a MessageChannel port.
 * Rejects when no active worker exists, the worker fails, or the reply does
 * not arrive within REQUEST_TIMEOUT_MS.
 */
async function callWorker(message: { type: string; id: number } & Record<string, unknown>): Promise<WorkerReply> {
  const registration = await registerServiceWorker();
  const worker = registration?.active;
  if (!worker) throw new Error("Cadencia SW: no active worker");

  return withTimeout(
    new Promise<WorkerReply>((resolve, reject) => {
      const channel = new MessageChannel();
      channel.port1.onmessage = (event: MessageEvent<WorkerReply>) => {
        channel.port1.close();
        resolve(event.data);
      };
      channel.port1.onmessageerror = () => {
        channel.port1.close();
        reject(new Error("Cadencia SW: malformed reply"));
      };
      // Transfer the port; the worker replies on it exactly once.
      worker.postMessage(message, [channel.port2]);
    }),
    message.type,
  );
}

/**
 * Ask the worker to store a complete copy of an audio URL (cache-on-first-
 * play). Resolves "cached" once the full body is verifiably in the cache -
 * including when it was already there ("already-cached" short-circuit).
 */
export async function requestLessonCache(url: string): Promise<"cached" | "failed"> {
  const reply = await callWorker({
    type: WORKER_MSG_TYPES.cacheAudio,
    id: nextMessageId++,
    url,
  });
  return reply.type === WORKER_MSG_TYPES.audioCached ? "cached" : "failed";
}

/** Remove specific audio URLs from the on-device cache. */
export async function forgetCachedAudio(urls: readonly string[]): Promise<void> {
  const reply = await callWorker({
    type: WORKER_MSG_TYPES.forgetAudio,
    id: nextMessageId++,
    urls: [...urls],
  });
  if (reply.type !== WORKER_MSG_TYPES.audioForgotten || reply.forgotten < 0) {
    throw new Error("Cadencia SW: could not remove downloads");
  }
}

/** Audio URLs currently stored on-device (source of truth for the registry). */
export async function listCachedAudio(): Promise<string[]> {
  const reply = await callWorker({
    type: WORKER_MSG_TYPES.listCachedAudio,
    id: nextMessageId++,
  });
  if (reply.type !== WORKER_MSG_TYPES.cachedAudioList) return [];
  return reply.urls;
}
