import {
  CheckCircle,
  CircleNotch,
  Headphones,
  Pause,
  Play,
  SpeakerHigh,
  Warning,
  WarningCircle,
} from "@phosphor-icons/react";
import type { Icon } from "@phosphor-icons/react";

import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import type { LessonPlayerController } from "@/hooks/use-lesson-player";
import {
  formatClock,
  PLAYER_STATUS_LABEL,
  type PlayerStateName,
} from "@/lib/player-state";

/**
 * Non-color status pairing for the transport: every state gets a distinct
 * glyph AND a text label (DESIGN.md accessibility rules), so color never
 * carries the state alone.
 */
const STATUS_ICON: Record<PlayerStateName, Icon> = {
  loading: CircleNotch,
  ready: Headphones,
  playing: SpeakerHigh,
  paused: Pause,
  interrupted: Warning,
  error: WarningCircle,
  // The page switches to the entry reveal on completion, so this glyph only
  // guards against a stray render while the transition settles.
  completed: CheckCircle,
};

interface TransportCardProps {
  controller: LessonPlayerController;
}

/**
 * The eyes-free transport: status line, progress bar with an mm:ss readout,
 * and ONE primary control. During playback this card is the ONLY thing the
 * page renders - no entry text is visible (docs/PLAN.md P2).
 */
export function TransportCard({ controller }: TransportCardProps) {
  const { state, currentTime, duration, announcement, play, pause, reload } =
    controller;

  const durationKnown = Number.isFinite(duration) && duration > 0;

  // One primary action per state; explicit labels give every control an
  // accessible name without relying on surrounding context.
  let primary: { label: string; onPress?: () => void; iconOnly: boolean };
  switch (state) {
    case "loading":
      primary = { label: "Play", iconOnly: true };
      break;
    case "ready":
      primary = { label: "Play", onPress: play, iconOnly: true };
      break;
    case "paused":
      primary = { label: "Resume", onPress: play, iconOnly: true };
      break;
    case "playing":
      primary = { label: "Pause", onPress: pause, iconOnly: true };
      break;
    case "interrupted":
      primary = { label: "Resume playback", onPress: play, iconOnly: true };
      break;
    case "error":
      primary = { label: "Try again", onPress: reload, iconOnly: false };
      break;
    case "completed":
      primary = { label: "Done", iconOnly: false };
      break;
  }

  const PrimaryGlyph =
    state === "playing" ? Pause : state === "loading" ? CircleNotch : Play;
  const StatusGlyph = STATUS_ICON[state];

  return (
    <Card className="shadow-card">
      <CardContent className="flex flex-col items-center gap-gutter py-gutter text-center">
        {/* Screen-reader-only state announcements; the visible status row
            below stays static so live updates do not shift layout. */}
        <p role="status" className="sr-only">
          {announcement}
        </p>

        <p className="flex items-center gap-base text-heading">
          <StatusGlyph
            size={20}
            weight="fill"
            aria-hidden
            className={state === "loading" ? "shrink-0 animate-spin" : "shrink-0"}
          />
          {PLAYER_STATUS_LABEL[state]}
        </p>

        <Progress
          aria-label="Lesson position"
          value={Number.isFinite(currentTime) ? currentTime : null}
          max={durationKnown ? duration : 1}
          getAriaValueText={(_formatted, value) =>
            `${formatClock(value ?? Number.NaN)} of ${formatClock(duration)}`
          }
        />

        {/* Full-contrast clock: essential info, so no muted text here
            (DESIGN.md reserves muted for hints). Hidden from AT because the
            progress bar already announces position via aria-valuetext. */}
        <p className="text-body" aria-hidden>
          {formatClock(currentTime)} / {formatClock(duration)}
        </p>

        {primary.iconOnly ? (
          <Button
            variant="default"
            onClick={primary.onPress}
            disabled={primary.onPress === undefined}
            aria-label={primary.label}
            className="size-16 rounded-full"
          >
            <PrimaryGlyph className="size-8" weight="fill" aria-hidden />
          </Button>
        ) : (
          <Button
            variant="default"
            onClick={primary.onPress}
            disabled={primary.onPress === undefined}
            className="min-h-touch px-gutter"
          >
            {primary.label}
          </Button>
        )}

        {state === "interrupted" ? (
          <p className="text-muted-foreground">
            Playback stopped unexpectedly. Resume picks up where it stopped.
          </p>
        ) : null}
        {state === "error" ? (
          <p className="text-muted-foreground">
            The audio could not be loaded. Trying again restarts from your last
            position.
          </p>
        ) : null}
      </CardContent>
    </Card>
  );
}
