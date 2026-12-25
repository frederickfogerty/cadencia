/**
 * Rhythm necklaces (DESIGN.md "Rhythm shapes"): Cuban patterns laid out on a
 * 16-pulse circle, two bars of cut time, one pulse per eighth note. The hits
 * joined up make a polygon, and that polygon is a lesson's cover art.
 *
 * Everything is derived from the lesson's position in the course, so covers
 * need no image assets and new lessons get art automatically.
 */

export const PULSES = 16;

export interface Rhythm {
  id: string;
  name: string;
  /** Pulse indexes (0-15) that sound, ascending. */
  hits: readonly number[];
}

export const RHYTHMS: readonly Rhythm[] = [
  { id: "son-3-2", name: "Son clave, 3-2", hits: [0, 3, 6, 10, 12] },
  { id: "tresillo", name: "Tresillo", hits: [0, 3, 6, 8, 11, 14] },
  { id: "rumba-3-2", name: "Rumba clave, 3-2", hits: [0, 3, 7, 10, 12] },
  {
    id: "cinquillo",
    name: "Cinquillo",
    hits: [0, 2, 3, 5, 6, 8, 10, 11, 13, 14],
  },
  { id: "son-2-3", name: "Son clave, 2-3", hits: [2, 4, 8, 11, 14] },
];

/** Colour worlds a lesson can live in (tokens in globals.css). */
export const LESSON_SLEEVES = ["tomato", "mango", "lagoon", "cane"] as const;
export type LessonSleeve = (typeof LESSON_SLEEVES)[number];

/** Every colour world, including the page ground and the neutral surfaces. */
export type Sleeve = LessonSleeve | "guava" | "paper" | "ink";

/** Cover for a 1-based lesson index. 4 sleeves x 5 rhythms = 20 before a repeat. */
export function lessonCover(index: number): {
  sleeve: LessonSleeve;
  rhythm: Rhythm;
} {
  const i = Math.max(0, Math.trunc(index) - 1);
  return {
    sleeve: LESSON_SLEEVES[i % LESSON_SLEEVES.length]!,
    rhythm: RHYTHMS[i % RHYTHMS.length]!,
  };
}

/** Position of a pulse on a circle centred on 0,0; pulse 0 is at the top. */
export function pulsePoint(
  pulse: number,
  radius: number,
): { x: number; y: number } {
  const angle = (pulse / PULSES) * Math.PI * 2 - Math.PI / 2;
  const round = (n: number) => Math.round(n * 100) / 100 + 0;
  return {
    x: round(Math.cos(angle) * radius),
    y: round(Math.sin(angle) * radius),
  };
}

/** SVG `points` for the polygon that joins a rhythm's hits. */
export function rhythmPolygon(rhythm: Rhythm, radius: number): string {
  return rhythm.hits
    .map((hit) => {
      const { x, y } = pulsePoint(hit, radius);
      return `${x},${y}`;
    })
    .join(" ");
}
