import {
  PULSES,
  pulsePoint,
  rhythmPolygon,
  type Rhythm,
} from "@/lib/rhythm";
import { cn } from "@/lib/utils";

const BEAD_RADIUS = 74;
const TRACK_RADIUS = 95;

interface RhythmArtProps {
  rhythm: Rhythm;
  className?: string;
  /** Runs the pulse around the necklace. */
  playing?: boolean;
  /** 0-1. When given, a progress track is drawn around the necklace. */
  progress?: number;
  /** Drops the rests so the art stays legible at thumbnail size. */
  compact?: boolean;
}

/**
 * Cadencia's artwork: a rhythm drawn on its 16-pulse circle. Large beads are
 * the hits, small ones the rests, and the polygon joins the hits. Decorative
 * everywhere (hidden from assistive tech); state is always given in text too.
 */
export function RhythmArt({
  rhythm,
  className,
  playing = false,
  progress,
  compact = false,
}: RhythmArtProps) {
  const extent = progress === undefined ? BEAD_RADIUS + 12 : TRACK_RADIUS + 4;
  const hits = new Set(rhythm.hits);

  return (
    <svg
      viewBox={`${-extent} ${-extent} ${extent * 2} ${extent * 2}`}
      aria-hidden
      className={cn("block", className)}
    >
      {progress !== undefined ? (
        <g fill="none" strokeWidth={6} transform="rotate(-90)">
          <circle r={TRACK_RADIUS} className="stroke-foreground/20" />
          {progress > 0 ? (
            <circle
              r={TRACK_RADIUS}
              pathLength={1}
              strokeDasharray={`${Math.min(progress, 1)} 1`}
              strokeLinecap="round"
              className="stroke-foreground"
            />
          ) : null}
        </g>
      ) : null}

      <polygon
        points={rhythmPolygon(rhythm, BEAD_RADIUS)}
        strokeLinejoin="round"
        strokeWidth={4}
        className="fill-art-shape stroke-art-shape"
      />

      {Array.from({ length: PULSES }, (_, pulse) => {
        const isHit = hits.has(pulse);
        if (compact && !isHit) return null;
        const { x, y } = pulsePoint(pulse, BEAD_RADIUS);
        return (
          <g key={pulse} transform={`translate(${x} ${y})`}>
            <circle
              r={isHit ? (compact ? 12 : 9.5) : 3}
              className={cn(
                isHit ? "fill-art-hit" : "fill-art-rest",
                playing && (isHit ? "animate-hit" : "animate-rest"),
              )}
              style={
                playing
                  ? {
                      animationDelay: `calc(var(--duration-cycle) * ${pulse / PULSES})`,
                    }
                  : undefined
              }
            />
          </g>
        );
      })}
    </svg>
  );
}
