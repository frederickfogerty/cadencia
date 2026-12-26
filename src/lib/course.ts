import { useEffect, useState } from "react";

import type { Song } from "./songs";

/**
 * Course manifest access (P2).
 *
 * The manifest is generated data shipped as a static asset
 * (public/audio/lessons.json, produced by scripts/generate-lessons per
 * AUDIO-PIPELINE.md). It is fetched once per session and cached at module
 * level; vocabulary is never hardcoded in app code (AGENTS.md).
 */

export interface LessonEntry {
  id: string;
  es: string;
  en: string;
  pos: string;
  tags: string[];
  /** Where the Spanish begins in the lesson audio. */
  startSeconds: number;
  /** Where the English begins, after the pause for recalling it. */
  meaningSeconds: number;
  /** Optional salsa culture fun-fact shown by the rotating banner. */
  fact?: string;
}

export interface Lesson {
  id: string;
  /** 1-based position in the single linear course. */
  index: number;
  kind: "phrases" | "words";
  title: string;
  durationSeconds: number;
  /** Where the spoken introduction ends and the first word begins. */
  introSeconds: number;
  /** Where the last word is over, when the lesson goes on after it. */
  outroStartSeconds?: number;
  /** Absolute web path of the pre-generated MP3. */
  audioPath: string;
  entries: LessonEntry[];
  /** The song a song lesson teaches; absent in the fixed course. */
  song?: Song;
}

export interface CourseInfo {
  id: string;
  title: string;
}

export interface CourseManifest {
  version: number;
  course: CourseInfo;
  lessons: Lesson[];
}

const MANIFEST_URL = "/audio/lessons.json";

/**
 * Ceiling for one manifest fetch. The manifest is small and local-first;
 * anything slower than this is a dead/half-open network, and the loading
 * state must resolve instead of hanging (useCourseManifest surfaces the
 * error with a retry).
 */
const MANIFEST_FETCH_TIMEOUT_MS = 8000;

let cached: Promise<CourseManifest> | null = null;

async function fetchManifest(): Promise<CourseManifest> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), MANIFEST_FETCH_TIMEOUT_MS);
  try {
    const response = await fetch(MANIFEST_URL, { signal: controller.signal });
    if (!response.ok) {
      throw new Error(`Manifest request failed: ${response.status}`);
    }
    return (await response.json()) as CourseManifest;
  } catch (error: unknown) {
    if ((error as DOMException | null)?.name === "AbortError") {
      throw new Error(
        `Manifest request timed out after ${MANIFEST_FETCH_TIMEOUT_MS / 1000}s`,
      );
    }
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

/** Load (and memoise) the course manifest. Failures are not cached. */
export function loadCourseManifest(): Promise<CourseManifest> {
  cached ??= fetchManifest().catch((error: unknown) => {
    cached = null; // allow a later retry to hit the network again
    throw error;
  });
  return cached;
}

export type ManifestState =
  | { status: "loading" }
  | { status: "ready"; manifest: CourseManifest }
  | { status: "error"; retry: () => void };

/** React seam over loadCourseManifest with an explicit retry affordance. */
export function useCourseManifest(): ManifestState {
  const [state, setState] = useState<ManifestState>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setState({ status: "loading" });
    loadCourseManifest()
      .then((manifest) => {
        if (!cancelled) setState({ status: "ready", manifest });
      })
      .catch(() => {
        if (!cancelled) {
          // Stable setter; retry simply bumps the effect's attempt counter.
          setState({ status: "error", retry: () => setAttempt((n) => n + 1) });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [attempt]);

  return state;
}
