import { useEffect, useState } from "react";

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
  /** Absolute web path of the pre-generated MP3. */
  audioPath: string;
  entries: LessonEntry[];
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

let cached: Promise<CourseManifest> | null = null;

async function fetchManifest(): Promise<CourseManifest> {
  const response = await fetch(MANIFEST_URL);
  if (!response.ok) {
    throw new Error(`Manifest request failed: ${response.status}`);
  }
  return (await response.json()) as CourseManifest;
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
