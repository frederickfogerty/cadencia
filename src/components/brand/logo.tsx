import { cn } from "@/lib/utils";

/**
 * The mark is a letter C drawn as a rhythm necklace: the arc is the bar and
 * the five beads sit exactly where the five hits of the 3-2 son clave fall on
 * a 16-pulse circle (turned so the widest rest opens the C). Geometry source:
 * brand/build.mjs, which also renders the app icons.
 */
const MARK_ARC = "M 21.21 -21.21 A 30 30 0 1 0 21.21 21.21";
const MARK_BEADS: readonly (readonly [number, number])[] = [
  [21.21, 21.21],
  [-11.48, 27.72],
  [-30, 0],
  [0, -30],
  [21.21, -21.21],
];

export function LogoMark({ className }: { className?: string }) {
  return (
    <svg
      viewBox="-46.4 -42 84 84"
      aria-hidden
      className={cn("shrink-0", className)}
    >
      <path
        d={MARK_ARC}
        fill="none"
        stroke="currentColor"
        strokeWidth={7}
        strokeLinecap="round"
      />
      {MARK_BEADS.map(([x, y]) => (
        <circle key={`${x},${y}`} cx={x} cy={y} r={10.5} fill="currentColor" />
      ))}
    </svg>
  );
}

/** Mark plus name. The name is real text, so it stays selectable and named. */
export function Wordmark({ className }: { className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-2", className)}>
      <LogoMark className="size-9" />
      <span className="font-display text-title tracking-wide">Cadencia</span>
    </span>
  );
}
