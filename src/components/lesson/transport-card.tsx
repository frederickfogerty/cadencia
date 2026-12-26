import {
  ArrowCounterClockwise,
  CheckCircle,
  CircleNotch,
  FastForward,
  Headphones,
  Pause,
  Play,
  SkipBack,
  SpeakerHigh,
  Warning,
  WarningCircle,
} from "@phosphor-icons/react";
import type { Icon } from "@phosphor-icons/react";

import { Button } from "@/components/ui/button";
import { RhythmArt } from "@/components/brand/rhythm-art";
import { Progress } from "@/components/ui/progress";
import type { LessonPlayerController } from "@/hooks/use-lesson-player";
import {
  formatClock,
  PLAYER_STATUS_LABEL,
  type PlayerStateName,
} from "@/lib/player-state";
import { RHYTHMS, type Rhythm } from "@/lib/rhythm";

/**
 * Non-color status pairing for the transport: every state gets a distinct
 * glyph AND a text label (DESIGN.md, Accessibility), so color never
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
  /** The lesson's rhythm; it is the artwork around the control. */
  rhythm?: Rhythm;
  /** What the lesson teaches, for the control that goes back to its start. */
  noun?: "word" | "phrase";
}

/**
 * The eyes-free transport: the lesson's rhythm necklace with ONE primary
 * control at its centre and the ways back below it. The track around it is the
 * position, and while audio plays a pulse runs through the beads.
 */
export function TransportCard({
  controller,
  rhythm = RHYTHMS[0]!,
  noun = "word",
}: TransportCardProps) {
  const {
    state,
    currentTime,
    duration,
    announcement,
    play,
    pause,
    reload,
    skipBack,
    restart,
    inIntro,
    skipIntro,
  } = controller;

  const canGoBack =
    currentTime > 0 && state !== "loading" && state !== "error";

  const canSkipIntro =
    state === "ready" || state === "playing" || state === "paused";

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
  const progress =
    durationKnown && Number.isFinite(currentTime) ? currentTime / duration : 0;

  return (
    <div className="flex flex-col items-center gap-gutter text-center">
      {/* Screen-reader-only state announcements; the visible status row
          below stays static so live updates do not shift layout. */}
      <p role="status" className="sr-only">
        {announcement}
      </p>

      <div className="relative size-ring">
        <Progress
          aria-label="Lesson position"
          value={Number.isFinite(currentTime) ? currentTime : null}
          max={durationKnown ? duration : 1}
          getAriaValueText={(_formatted, value) =>
            `${formatClock(value ?? Number.NaN)} of ${formatClock(duration)}`
          }
          className="size-full"
        >
          <RhythmArt
            rhythm={rhythm}
            progress={progress}
            playing={state === "playing"}
            className="size-full"
          />
        </Progress>

        <div className="absolute inset-0 grid place-items-center">
          {primary.iconOnly ? (
            <Button
              onClick={primary.onPress}
              disabled={primary.onPress === undefined}
              aria-label={primary.label}
              className="size-24 disabled:opacity-100 sm:size-28"
            >
              <PrimaryGlyph
                className={
                  state === "loading" ? "size-10 animate-spin" : "size-10"
                }
                weight="fill"
                aria-hidden
              />
            </Button>
          ) : (
            <Button
              size="lg"
              onClick={primary.onPress}
              disabled={primary.onPress === undefined}
            >
              {primary.label}
            </Button>
          )}
        </div>
      </div>

      <div className="flex flex-col items-center gap-1">
        {/* Hidden from AT because the progress ring already announces the
            position via aria-valuetext. */}
        <p className="text-title font-bold tabular-nums" aria-hidden>
          {formatClock(Number.isFinite(currentTime) ? currentTime : 0)} /{" "}
          {formatClock(duration)}
        </p>
        <p className="flex items-center gap-2 text-label">
          <StatusGlyph
            size={18}
            weight="bold"
            aria-hidden
            className={state === "loading" ? "shrink-0 animate-spin" : "shrink-0"}
          />
          {PLAYER_STATUS_LABEL[state]}
        </p>
      </div>

      {/* Always rendered, so nothing moves when the lesson starts. */}
      {inIntro && canSkipIntro ? (
        <Button variant="outline" onClick={skipIntro}>
          <FastForward weight="bold" aria-hidden />
          Skip introduction
        </Button>
      ) : (
        <div className="flex gap-2">
          <Button
            variant="outline"
            onClick={skipBack}
            disabled={!canGoBack}
          >
            <SkipBack weight="bold" aria-hidden />
            {/* The smallest phones have room for one word here. */}
            <span>
              Replay<span className="max-[374px]:sr-only"> {noun}</span>
            </span>
          </Button>
          <Button variant="outline" onClick={restart} disabled={!canGoBack}>
            <ArrowCounterClockwise weight="bold" aria-hidden />
            Start again
          </Button>
        </div>
      )}

      {state === "interrupted" ? (
        <p className="max-w-xs">
          Playback stopped unexpectedly. Resume picks up where it stopped.
        </p>
      ) : null}
      {state === "error" ? (
        <p className="max-w-xs">
          The audio could not be loaded. Trying again restarts from your last
          position.
        </p>
      ) : null}
    </div>
  );
}
