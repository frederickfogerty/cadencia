import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";

import {
  PLAYER_ANNOUNCEMENT,
  type PlayerStateName,
} from "@/lib/player-state";
import type { LessonPlayerController } from "@/hooks/use-lesson-player";
import { GradingConfirmation } from "./grading-confirmation";
import { EntryReveal } from "./entry-reveal";
import { TransportCard } from "./transport-card";
import type { Lesson } from "@/lib/course";

/**
 * SSR smoke renders (node environment, no DOM): prove the lesson components
 * paint their full control surface - accessible names, pressed states, live
 * regions, status pairs - without a browser. Interactions stay covered by
 * the pure state-machine and grading-helper tests.
 */

const noop = () => {};

/** Normalize SSR output for text matching (drop comment separators, unescape). */
function text(html: string): string {
  return html
    .replace(/<!-- -->/g, "")
    .replace(/&#x27;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&");
}

const controller = (
  state: PlayerStateName,
  overrides: Partial<LessonPlayerController> = {},
): LessonPlayerController => ({
  state,
  currentTime: 10,
  duration: 327,
  announcement: PLAYER_ANNOUNCEMENT[state],
  play: noop,
  pause: noop,
  reload: noop,
  skipBack: noop,
  restart: noop,
  inIntro: false,
  skipIntro: noop,
  ...overrides,
});

const lesson: Lesson = {
  id: "lesson-01",
  index: 1,
  kind: "phrases",
  title: "Salsa Phrases - Jaleos & Calls",
  durationSeconds: 327.77,
  introSeconds: 11.5,
  audioPath: "/audio/lessons/lesson-01.mp3",
  entries: [
    { id: "a", es: "¡Sabroso!", en: "Tasty!", pos: "phrase", tags: [], startSeconds: 11.5, meaningSeconds: 17 },
    { id: "b", es: "¡Dale!", en: "Go for it!", pos: "phrase", tags: [], startSeconds: 26, meaningSeconds: 31 },
  ],
};

describe("TransportCard render surface", () => {
  it("ready paints a named Play control and a labelled progressbar", () => {
    const html = renderToString(<TransportCard controller={controller("ready")} />);
    expect(html).toContain('aria-label="Play"');
    expect(html).toContain('role="progressbar"');
    expect(html).toContain('aria-valuetext="0:10 of 5:27"');
    expect(html).toContain("Ready");
    // Live region exists for state announcements.
    expect(html).toContain('role="status"');
  });

  it("playing exposes Pause and the two ways back, and no entry text", () => {
    const html = renderToString(<TransportCard controller={controller("playing")} />);
    expect(html).toContain('aria-label="Pause"');
    expect(html).toContain("Playing");
    expect(html.replace(/<[^>]*>/g, "")).toContain("Replay word");
    expect(html).toContain("Start again");
    // No entry text may leak into the eyes-free view.
    expect(html).not.toContain("Sabroso");
  });

  it("offers to skip the introduction only while it lasts", () => {
    const render = (state: PlayerStateName, inIntro: boolean) =>
      renderToString(<TransportCard controller={controller(state, { inIntro })} />);
    expect(render("ready", true)).toContain("Skip introduction");
    expect(render("playing", true)).toContain("Skip introduction");
    expect(render("playing", false)).not.toContain("Skip introduction");
    expect(render("loading", true)).not.toContain("Skip introduction");
  });

  it("interrupted offers Resume playback with explanatory copy", () => {
    const html = renderToString(
      <TransportCard controller={controller("interrupted")} />,
    );
    expect(html).toContain("Resume playback");
    expect(html).toContain("Interrupted");
    expect(html).toContain("Playback stopped unexpectedly");
  });

  it("error offers Try again (reload) with explanatory copy", () => {
    const html = renderToString(<TransportCard controller={controller("error")} />);
    expect(html).toContain("Try again");
    expect(html).toContain("Audio error");
  });

  it("loading disables the transport until metadata arrives", () => {
    const html = renderToString(<TransportCard controller={controller("loading")} />);
    expect(html).toMatch(/aria-label="Play"[^>]*disabled|disabled[^>]*aria-label="Play"/);
    expect(html).toContain("Loading");
  });
});

describe("EntryReveal render surface", () => {
  it("renders one chip per entry with es + en and pressed state", () => {
    const html = text(
      renderToString(
        <EntryReveal
          lesson={lesson}
          missed={new Set(["a"])}
          onToggleMissed={noop}
          onLeaveWithoutSaving={noop}
          onSubmitGrading={noop}
          onStartAgain={noop}
        />,
      ),
    );
    expect(html).toContain("¡Sabroso!");
    expect(html).toContain("Tasty!");
    expect(html).toContain('aria-pressed="true"'); // marked chip
    expect(html).toContain('aria-pressed="false"'); // unmarked chip
    expect(html).toContain("1 phrase marked for review");
    expect(html).toContain("Submit grading");
    expect(html).toContain("Leave without saving");
    expect(html).toContain("Nothing saves until you submit");
  });

  it("announces the review phase politely", () => {
    const html = text(
      renderToString(
        <EntryReveal
          lesson={lesson}
          missed={new Set()}
          onToggleMissed={noop}
          onLeaveWithoutSaving={noop}
          onSubmitGrading={noop}
          onStartAgain={noop}
        />,
      ),
    );
    expect(html).toContain("Reviewing 2 phrases");
  });
});

describe("GradingConfirmation render surface", () => {
  it("confirms saved progress with the store-provable summary", () => {
    const html = text(
      renderToString(
        <GradingConfirmation
          lesson={lesson}
          missedCount={1}
          onBackToLessons={noop}
        />,
      ),
    );
    expect(html).toContain("Progress saved!");
    expect(html).toContain(
      "1 of 2 phrases marked as missed. We'll bring it back tomorrow.",
    );
    expect(html).toContain("Back to lessons");
    expect(html).toContain("Grading submitted. Progress saved.");
  });
  it("sends the learner to the song after a song lesson", () => {
    const song = {
      id: "song",
      title: "La Vida",
      artist: "Artist",
      words: ["a", "b"],
      titleSeconds: 1,
      spotifyId: "123",
    };
    const html = text(
      renderToString(
        <GradingConfirmation
          lesson={{ ...lesson, kind: "words", song }}
          missedCount={0}
          onBackToLessons={noop}
        />,
      ),
    );
    expect(html).toContain("Now go and listen to");
    expect(html).toContain("La Vida");
    expect(html).toContain('href="https://open.spotify.com/track/123"');
  });
});
