/**
 * Controllable HTMLAudioElement stand-in for component-level tests.
 *
 * The player hook (src/hooks/use-lesson-player.ts) lazily constructs
 * `new Audio()` and drives it via play()/pause()/load()/src/currentTime,
 * reacting to the DOM events a browser would fire. This stub records those
 * mechanics and lets tests emit the exact events (loadedmetadata / play /
 * playing / pause / ended / timeupdate) so the state machine can be driven
 * deterministically without a real media stack.
 *
 * Only used by tests; not part of the shipped bundle.
 */
export class FakeAudio {
  preload = "metadata";
  src = "";
  currentTime = 0;
  duration = Number.NaN;
  paused = true;
  error: { code: number } | null = null;
  playCalls = 0;
  loadCalls = 0;
  private target = new EventTarget();

  play(): Promise<void> {
    this.playCalls += 1;
    this.paused = false;
    this.dispatch("play");
    this.dispatch("playing");
    return Promise.resolve();
  }

  pause(): void {
    this.paused = true;
    this.dispatch("pause");
  }

  load(): void {
    this.loadCalls += 1;
    this.paused = true;
    this.error = null;
    this.currentTime = 0;
  }

  /** Test driver: the current source broke (MEDIA_ERR_NETWORK). */
  fail(): void {
    this.error = { code: 2 };
    this.dispatch("error");
  }

  /** Test driver: emit a DOM-style event exactly as a browser would. */
  dispatch(type: string): void {
    this.target.dispatchEvent(new Event(type));
  }

  addEventListener(type: string, listener: EventListenerOrEventListenerObject): void {
    this.target.addEventListener(type, listener);
  }

  removeEventListener(type: string, listener: EventListenerOrEventListenerObject): void {
    this.target.removeEventListener(type, listener);
  }
}

export interface FakeAudioFixture {
  /** The instance `new Audio()` will return until reinstall(). */
  element: FakeAudio;
  /** Create a fresh instance and wire it to the global Audio constructor. */
  install: () => void;
}

/** Install `new Audio()` -> FakeAudio and return the live fixture. */
export function makeFakeAudio(): FakeAudioFixture {
  const fixture = {} as FakeAudioFixture;
  fixture.install = () => {
    fixture.element = new FakeAudio();
    const Ctor = (class {
      constructor() {
        return fixture.element;
      }
    }) as unknown as typeof Audio;
    Object.defineProperty(globalThis, "Audio", {
      configurable: true,
      value: Ctor,
    });
  };
  fixture.install();
  return fixture;
}
