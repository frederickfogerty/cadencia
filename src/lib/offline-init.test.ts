import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { initOfflineSupport } from "./offline-init";
import { useDownloadsStore } from "@/stores/downloads-store";

/**
 * Startup offline reconciliation (docs/PLAN.md P3): prune-only. Registration
 * is mocked so no navigator/serviceWorker is needed; the REAL downloads
 * store's pruneToCachedUrls action is spied to assert it is driven by the
 * worker's actual cached-URL list — and only when the worker answered.
 */

const bridgeMock = vi.hoisted(() => ({
  registerServiceWorker: vi.fn(),
  listCachedAudio: vi.fn(),
  onServiceWorkerReplaced: vi.fn(),
}));

vi.mock("@/lib/sw-bridge", () => bridgeMock);

const capacitorMock = vi.hoisted(() => ({ isNativePlatform: vi.fn(() => false) }));
vi.mock("@capacitor/core", () => ({ Capacitor: capacitorMock }));

describe("initOfflineSupport", () => {
  let pruneSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    bridgeMock.registerServiceWorker.mockReset();
    bridgeMock.listCachedAudio.mockReset();
    pruneSpy = vi
      .spyOn(useDownloadsStore.getState(), "pruneToCachedUrls")
      .mockClear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("does not touch the cache when registration resolves null", async () => {
    bridgeMock.registerServiceWorker.mockResolvedValue(null);

    await initOfflineSupport();

    expect(bridgeMock.listCachedAudio).not.toHaveBeenCalled();
    expect(pruneSpy).not.toHaveBeenCalled();
  });

  it("never registers a worker in the native app", async () => {
    capacitorMock.isNativePlatform.mockReturnValueOnce(true);

    await initOfflineSupport();

    expect(bridgeMock.registerServiceWorker).not.toHaveBeenCalled();
  });

  it("skips the prune when listing the cache fails (never invents availability)", async () => {
    bridgeMock.registerServiceWorker.mockResolvedValue(
      {} as ServiceWorkerRegistration,
    );
    bridgeMock.listCachedAudio.mockRejectedValue(new Error("cache gone"));

    await expect(initOfflineSupport()).resolves.toBeUndefined();

    expect(pruneSpy).not.toHaveBeenCalled();
  });

  it("prunes the registry to exactly the worker-listed cached urls", async () => {
    bridgeMock.registerServiceWorker.mockResolvedValue(
      { scope: "/" } as ServiceWorkerRegistration,
    );
    const cached = ["/audio/lessons/lesson-01.mp3", "/audio/lessons/lesson-02.mp3"];
    bridgeMock.listCachedAudio.mockResolvedValue(cached);

    await initOfflineSupport();

    expect(bridgeMock.listCachedAudio).toHaveBeenCalledTimes(1);
    expect(pruneSpy).toHaveBeenCalledTimes(1);
    expect(pruneSpy).toHaveBeenCalledWith(cached);
  });

  it("prunes again when an updated worker takes over and purges old audio", async () => {
    bridgeMock.registerServiceWorker.mockResolvedValue(
      { scope: "/" } as ServiceWorkerRegistration,
    );
    bridgeMock.listCachedAudio.mockResolvedValueOnce([
      "/audio/lessons/lesson-01.mp3",
    ]);
    await initOfflineSupport();

    bridgeMock.listCachedAudio.mockResolvedValueOnce([]);
    bridgeMock.onServiceWorkerReplaced.mock.lastCall![0]();
    await vi.waitFor(() => expect(pruneSpy).toHaveBeenLastCalledWith([]));
  });
});
