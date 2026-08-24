// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { subscribeToResume } from "./reminders";

/**
 * subscribeToResume — revenue: the resume-time re-check fires on BOTH the
 * native App plugin and the WebView page-lifecycle events (visibilitychange
 * / pageshow, docs/P4-REMINDER-CONTRACT.md rule 3), keeps firing only while
 * subscribed, and tears every listener down cleanly — including the case
 * where the native @capacitor/app bridge resolves AFTER the caller already
 * unsubscribed (its freshly-created handle must be removed, not retained).
 */

const appHarness = vi.hoisted(() => {
  const callbacks: Array<(s: { isActive: boolean }) => void> = [];
  const handles: Array<{ remove: () => void }> = [];
  let pendingResolver: ((handle: { remove: () => void }) => void) | null = null;

  const addListener = vi.fn(
    async (_name: string, cb: (s: { isActive: boolean }) => void): Promise<{
      remove: () => void;
    }> => {
      callbacks.push(cb);
      return new Promise<{ remove: () => void }>((resolve) => {
        pendingResolver = resolve;
      });
    },
  );

  return {
    callbacks,
    handles,
    addListener,
    resolvePending: () => {
      if (!pendingResolver) {
        throw new Error("no pending App.addListener call to resolve");
      }
      const handle = { remove: vi.fn() };
      handles.push(handle);
      const resolve = pendingResolver;
      pendingResolver = null;
      resolve(handle);
    },
  };
});

vi.mock("@capacitor/core", () => ({
  Capacitor: { isNativePlatform: () => true },
}));
vi.mock("@capacitor/app", () => ({ App: { addListener: appHarness.addListener } }));

/** Let the dynamic-import promise chain settle (real timers, microtasks). */
async function flush(): Promise<void> {
  await vi.dynamicImportSettled();
  for (let i = 0; i < 5; i++) await Promise.resolve();
}

function setVisibility(visibility: "visible" | "hidden"): void {
  Object.defineProperty(document, "visibilityState", {
    configurable: true,
    get: () => visibility,
  });
}

beforeEach(() => {
  appHarness.callbacks.length = 0;
  appHarness.handles.length = 0;
  appHarness.addListener.mockClear();
  setVisibility("visible");
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("subscribeToResume page-lifecycle events", () => {
  it("fires onResume on visibilitychange-visible and on pageshow", () => {
    const onResume = vi.fn();
    const unsubscribe = subscribeToResume(onResume);
    expect(onResume).not.toHaveBeenCalled();

    document.dispatchEvent(new Event("visibilitychange"));
    window.dispatchEvent(new Event("pageshow"));

    expect(onResume).toHaveBeenCalledTimes(2);
    unsubscribe();
  });

  it("ignores visibilitychange while the document is hidden", () => {
    const onResume = vi.fn();
    subscribeToResume(onResume);

    setVisibility("hidden");
    document.dispatchEvent(new Event("visibilitychange"));
    expect(onResume).not.toHaveBeenCalled();

    setVisibility("visible");
    document.dispatchEvent(new Event("visibilitychange"));
    expect(onResume).toHaveBeenCalledTimes(1);
  });

  it("stops firing entirely after unsubscribe", () => {
    const onResume = vi.fn();
    const unsubscribe = subscribeToResume(onResume);

    document.dispatchEvent(new Event("visibilitychange"));
    window.dispatchEvent(new Event("pageshow"));
    expect(onResume).toHaveBeenCalledTimes(2);

    unsubscribe();
    document.dispatchEvent(new Event("visibilitychange"));
    window.dispatchEvent(new Event("pageshow"));
    expect(onResume).toHaveBeenCalledTimes(2);
  });

  it("unsubscribe removes both DOM listeners", () => {
    const docRemover = vi.spyOn(document, "removeEventListener");
    const winRemover = vi.spyOn(window, "removeEventListener");

    const unsubscribe = subscribeToResume(vi.fn());
    unsubscribe();

    expect(docRemover).toHaveBeenCalledWith(
      "visibilitychange",
      expect.any(Function),
    );
    expect(winRemover).toHaveBeenCalledWith("pageshow", expect.any(Function));
  });
});

describe("subscribeToResume native App plugin path", () => {
  it("attaches an appStateChange listener and fires on active resumption", async () => {
    const onResume = vi.fn();
    const unsubscribe = subscribeToResume(onResume);

    await flush();
    appHarness.resolvePending();
    await flush();

    expect(appHarness.addListener).toHaveBeenCalledWith(
      "appStateChange",
      expect.any(Function),
    );
    expect(appHarness.callbacks).toHaveLength(1);

    appHarness.callbacks[0]!({ isActive: true });
    expect(onResume).toHaveBeenCalledTimes(1);

    // Backgrounding must not count as a resume.
    appHarness.callbacks[0]!({ isActive: false });
    expect(onResume).toHaveBeenCalledTimes(1);

    unsubscribe();
  });

  it("removes the native listener on unsubscribe", async () => {
    const unsubscribe = subscribeToResume(vi.fn());
    await flush();
    appHarness.resolvePending();
    await flush();

    expect(appHarness.handles).toHaveLength(1);
    unsubscribe();
    expect(appHarness.handles[0]!.remove).toHaveBeenCalledTimes(1);
  });

  it("drops the native handle when disposed before the bridge resolves", async () => {
    const unsubscribe = subscribeToResume(vi.fn());

    // Unsubscribe synchronously: the dynamic import of @capacitor/app has
    // NOT resolved yet, so no native handle exists to clean up directly.
    unsubscribe();

    // The import then resolves and App.addListener returns a handle; the
    // already-disposed subscription must remove it immediately rather than
    // leak it live for the whole session.
    await flush();
    expect(appHarness.addListener).toHaveBeenCalled();
    appHarness.resolvePending();
    await flush();

    expect(appHarness.handles).toHaveLength(1);
    expect(appHarness.handles[0]!.remove).toHaveBeenCalledTimes(1);
  });
});
