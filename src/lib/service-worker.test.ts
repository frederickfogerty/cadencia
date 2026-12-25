import { beforeAll, afterEach, describe, expect, it, vi } from "vitest";
import { DEVICE_AUDIO_QUERY, WORKER_MSG_TYPES } from "@/lib/sw-bridge";

/**
 * Unit tests for the REAL hand-written service worker (public/sw.js), imported
 * directly. The worker exposes its pure helpers through a test hook when no
 * worker global exists (node/vitest), so the exact shipped code is exercised -
 * not a copy. Node's undici provides Response/Headers for the 206 slicing
 * assertions.
 */

interface SwTestHooks {
  parseRangeHeader: (
    header: string,
  ) =>
    | { kind: "range"; start: number; end: number | null }
    | { kind: "suffix"; length: number }
    | null;
  resolveByteSlice: (
    parsed: { kind: "range"; start: number; end: number | null } | { kind: "suffix"; length: number },
    size: number,
  ) => { start: number; end: number } | null;
  buildPartialResponse: (
    cached: Response,
    rangeHeader: string,
  ) => Promise<Response>;
  shellAssetUrls: (html: string) => string[];
  cacheAudioFromNetwork: (
    url: string,
  ) => Promise<{ status: string; bytes?: number }>;
  listCachedAudioUrls: () => Promise<string[]>;
  serveLessonAudio: (request: Request) => Promise<Response>;
  serveClip: (
    request: { url: string },
    event: { waitUntil: (work: Promise<unknown>) => void },
  ) => Promise<Response>;
  DEVICE_AUDIO_QUERY: string;
  MSG_TYPES: Record<string, string>;
}

const hooks = () =>
  (globalThis as unknown as { __cadenciaSwTestHooks?: SwTestHooks })
    .__cadenciaSwTestHooks!;

beforeAll(async () => {
  // Side-effect import: attaches __cadenciaSwTestHooks in node.
  await import("../../public/sw.js");
});

/** Full cached-style response with deterministic byte content. */
function fullResponse(size: number): Response {
  const body = new Uint8Array(size);
  for (let i = 0; i < size; i++) body[i] = i % 251;
  return new Response(body, {
    status: 200,
    headers: {
      "Content-Type": "audio/mpeg",
      "Content-Length": String(size),
      "Accept-Ranges": "bytes",
    },
  });
}

async function bytes(response: Response): Promise<Uint8Array> {
  return new Uint8Array(await response.arrayBuffer());
}

describe("shellAssetUrls (install-time precache input)", () => {
  it("extracts hashed js + css assets from the built index.html", () => {
    const html = `<!doctype html><html><head>
      <script type="module" crossorigin src="/assets/index-B_oK0YlT.js"></script>
      <link rel="stylesheet" href="/assets/index-nE2rBReG.css">
    </head><body></body></html>`;
    expect(hooks().shellAssetUrls(html)).toEqual([
      "/assets/index-B_oK0YlT.js",
      "/assets/index-nE2rBReG.css",
    ]);
  });

  it("ignores external and non-asset URLs", () => {
    const html = `<link rel="manifest" href="/manifest.webmanifest">
      <script src="https://cdn.example.com/x.js"></script>
      <img src="/icons/icon-192.png">`;
    expect(hooks().shellAssetUrls(html)).toEqual([]);
  });
});

describe("parseRangeHeader", () => {
  it("parses a closed range", () => {
    expect(hooks().parseRangeHeader("bytes=0-99")).toEqual({
      kind: "range",
      start: 0,
      end: 99,
    });
    expect(hooks().parseRangeHeader(" bytes=200-299 ")).toEqual({
      kind: "range",
      start: 200,
      end: 299,
    });
  });

  it("parses an open-ended range", () => {
    expect(hooks().parseRangeHeader("bytes=100-")).toEqual({
      kind: "range",
      start: 100,
      end: null,
    });
  });

  it("parses a suffix range", () => {
    expect(hooks().parseRangeHeader("bytes=-512")).toEqual({
      kind: "suffix",
      length: 512,
    });
  });

  it("rejects multi-range, foreign units, garbage, and inverted ranges", () => {
    // All of these mean IGNORE the header and serve the full 200 body.
    expect(hooks().parseRangeHeader("bytes=0-1,5-9")).toBeNull();
    expect(hooks().parseRangeHeader("items=0-5")).toBeNull();
    expect(hooks().parseRangeHeader("")).toBeNull();
    expect(hooks().parseRangeHeader("bytes=-")).toBeNull();
    expect(hooks().parseRangeHeader("bytes=abc-def")).toBeNull();
    expect(hooks().parseRangeHeader("bytes=50-10")).toBeNull();
  });
});

describe("resolveByteSlice", () => {
  const SIZE = 100;

  it("clamps a closed range to the body", () => {
    expect(hooks().resolveByteSlice({ kind: "range", start: 10, end: 19 }, SIZE)).toEqual({
      start: 10,
      end: 19,
    });
    // end beyond the body clamps to size-1.
    expect(hooks().resolveByteSlice({ kind: "range", start: 90, end: 500 }, SIZE)).toEqual({
      start: 90,
      end: 99,
    });
  });

  it("resolves an open-ended range to the rest of the body", () => {
    expect(hooks().resolveByteSlice({ kind: "range", start: 40, end: null }, SIZE)).toEqual({
      start: 40,
      end: 99,
    });
    expect(hooks().resolveByteSlice({ kind: "range", start: 99, end: null }, SIZE)).toEqual({
      start: 99,
      end: 99,
    });
  });

  it("resolves suffix ranges from the end, clamped to the whole body", () => {
    expect(hooks().resolveByteSlice({ kind: "suffix", length: 10 }, SIZE)).toEqual({
      start: 90,
      end: 99,
    });
    // Suffix longer than the body -> whole body.
    expect(hooks().resolveByteSlice({ kind: "suffix", length: 1000 }, SIZE)).toEqual({
      start: 0,
      end: 99,
    });
  });

  it("marks out-of-bounds starts and zero-length suffixes unsatisfiable (416)", () => {
    expect(hooks().resolveByteSlice({ kind: "range", start: 100, end: null }, SIZE)).toBeNull();
    expect(hooks().resolveByteSlice({ kind: "range", start: 150, end: 160 }, SIZE)).toBeNull();
    expect(hooks().resolveByteSlice({ kind: "suffix", length: 0 }, SIZE)).toBeNull();
    expect(hooks().resolveByteSlice({ kind: "range", start: 0, end: 9 }, 0)).toBeNull();
  });
});

describe("buildPartialResponse (206 slicing of a cached full body)", () => {
  it("answers a mid-file Range request with exactly those bytes", async () => {
    const cached = fullResponse(1000);
    const partial = await hooks().buildPartialResponse(cached, "bytes=100-199");

    expect(partial.status).toBe(206);
    expect(partial.statusText).toBe("Partial Content");
    expect(partial.headers.get("Content-Range")).toBe("bytes 100-199/1000");
    expect(partial.headers.get("Content-Length")).toBe("100");
    expect(partial.headers.get("Content-Type")).toBe("audio/mpeg");
    expect(partial.headers.get("Accept-Ranges")).toBe("bytes");

    const sliced = await bytes(partial);
    expect(sliced.byteLength).toBe(100);
    // Deterministic generator: byte i holds i % 251.
    expect([...sliced.slice(0, 3)]).toEqual([100, 101, 102]);
    expect(sliced[99]).toBe(199);
  });

  it("serves an open-ended tail request down to the last byte", async () => {
    const partial = await hooks().buildPartialResponse(
      fullResponse(600),
      "bytes=597-",
    );
    expect(partial.status).toBe(206);
    expect(partial.headers.get("Content-Range")).toBe("bytes 597-599/600");
    const sliced = await bytes(partial);
    expect([...sliced]).toEqual([597 % 251, 598 % 251, 599 % 251]);
  });

  it("serves suffix requests from the end of the body", async () => {
    const partial = await hooks().buildPartialResponse(fullResponse(600), "bytes=-4");
    expect(partial.status).toBe(206);
    expect(partial.headers.get("Content-Range")).toBe("bytes 596-599/600");
    const sliced = await bytes(partial);
    expect(sliced.byteLength).toBe(4);
    expect(sliced[0]).toBe(596 % 251);
  });

  it("replies 416 with a sized Content-Range for unsatisfiable ranges", async () => {
    const partial = await hooks().buildPartialResponse(
      fullResponse(300),
      "bytes=500-600",
    );
    expect(partial.status).toBe(416);
    expect(partial.headers.get("Content-Range")).toBe("bytes */300");
  });

  it("ignores malformed/multi-range headers by serving the cached 200 intact", async () => {
    const cached = fullResponse(50);
    const passthrough = await hooks().buildPartialResponse(cached, "bytes=0-1,5-9");
    expect(passthrough.status).toBe(200);
    expect((await bytes(passthrough)).byteLength).toBe(50);
    expect(passthrough.headers.get("Content-Type")).toBe("audio/mpeg");
  });

  it("round-trips like a media element seeking around a lesson", async () => {
    // Simulates the sequence Safari/WKWebView issue while playing + seeking:
    // probe head, jump into the middle, read the final chunk. Each request
    // gets a FRESH response from the cache (as cache.match returns).
    const size = 2_500_000;
    const match = () => fullResponse(size);

    const first = await hooks().buildPartialResponse(match(), "bytes=0-1");
    expect((await bytes(first)).byteLength).toBe(2);

    const middle = await hooks().buildPartialResponse(
      match(),
      `bytes=${size - 64_000}-`,
    );
    expect(middle.status).toBe(206);
    expect(middle.headers.get("Content-Range")).toBe(
      `bytes ${size - 64_000}-${size - 1}/${size}`,
    );
    expect((await bytes(middle)).byteLength).toBe(64_000);

    const tail = await hooks().buildPartialResponse(match(), "bytes=-16");
    expect((await bytes(tail)).byteLength).toBe(16);
  });
});

/* --------------------------------------------------------------------- */
/* cacheAudioFromNetwork - atomic-commit contract (public/sw.js header):  */
/* a body is buffered in full and verified against Content-Length BEFORE  */
/* the single cache.put(), so an interrupted/partial download leaves the  */
/* cache EMPTY and reports failure - the cache only ever holds complete   */
/* 200 bodies, which is what the downloads registry relies on.            */
/* --------------------------------------------------------------------- */

describe("cacheAudioFromNetwork atomicity and error branches", () => {
  /** In-memory Cache-ish stand-in; keys are absolute URLs like the real API. */
  function makeFakeCache(initial: Array<[string, Response]> = []) {
    const store = new Map<string, Response>(initial);
    return {
      entries: store,
      match: vi.fn(async (url: string) => store.get(url)),
      put: vi.fn(async (request: Request | string, response: Response) => {
        const key = typeof request === "string" ? request : request.url;
        store.set(key, response);
      }),
      keys: vi.fn(async () =>
        [...store.keys()].map((key) => new Request(key)),
      ),
      delete: vi.fn(async (url: string) => store.delete(url)),
    };
  }

  type FakeCache = ReturnType<typeof makeFakeCache>;

  const AUDIO_URL = "https://cadencia.test/audio/lessons/lesson-01.mp3";

  let cache: FakeCache;

  function stubGlobals(fetchImpl?: (url: string) => unknown) {
    vi.stubGlobal("caches", { open: async () => cache });
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) =>
        (fetchImpl ?? (() => fullResponse(1000)))(url),
      ),
    );
  }

  function headerGet(headers: Record<string, string>) {
    return (name: string) => headers[name.toLowerCase()] ?? null;
  }

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("stores a fully buffered, length-verified body in one atomic put", async () => {
    cache = makeFakeCache();
    stubGlobals(() => fullResponse(1000));

    const result = await hooks().cacheAudioFromNetwork(AUDIO_URL);

    expect(result).toEqual({ status: "stored", bytes: 1000 });
    expect(cache.put).toHaveBeenCalledTimes(1);
    const stored = cache.put.mock.calls[0]![1] as Response;
    expect(stored.status).toBe(200);
    expect(stored.headers.get("Content-Length")).toBe("1000");
    expect(stored.headers.get("Accept-Ranges")).toBe("bytes");
    expect(stored.headers.get("Content-Type")).toBe("audio/mpeg");
    expect((await stored.arrayBuffer()).byteLength).toBe(1000);
  });

  it("an interrupted body download leaves the cache EMPTY and reports failure", async () => {
    cache = makeFakeCache();
    stubGlobals(() => ({
      ok: true,
      status: 200,
      headers: {
        get: headerGet({ "content-length": "1000" }),
      },
      // Network breaks in the middle of buffering: the body read rejects.
      arrayBuffer: async () => {
        throw new Error("connection reset during body read");
      },
    }));

    await expect(
      hooks().cacheAudioFromNetwork(AUDIO_URL),
    ).rejects.toThrow("connection reset during body read");

    expect(cache.entries.size).toBe(0);
    expect(cache.put).not.toHaveBeenCalled();
  });

  it("a short body that does not match Content-Length is discarded, not stored", async () => {
    cache = makeFakeCache();
    stubGlobals(() => ({
      ok: true,
      status: 200,
      headers: {
        get: headerGet({
          "content-length": "1000",
          "content-type": "audio/mpeg",
        }),
      },
      // Only 500 of the promised 1000 bytes arrive: partial download.
      arrayBuffer: async () => new Uint8Array(500),
    }));

    await expect(
      hooks().cacheAudioFromNetwork(AUDIO_URL),
    ).rejects.toThrow(/incomplete body/);

    expect(cache.entries.size).toBe(0);
    expect(cache.put).not.toHaveBeenCalled();
  });

  it("a non-200 response is rejected before anything is written", async () => {
    cache = makeFakeCache();
    stubGlobals(() =>
      new Response("not found", { status: 404, statusText: "Not Found" }),
    );

    await expect(
      hooks().cacheAudioFromNetwork(AUDIO_URL),
    ).rejects.toThrow(/unexpected response status 404/);

    expect(cache.entries.size).toBe(0);
    expect(cache.put).not.toHaveBeenCalled();
  });

  it("an already-cached healthy copy short-circuits with no second fetch", async () => {
    cache = makeFakeCache([[AUDIO_URL, fullResponse(1000)]]);
    const fetchSpy = vi.fn();
    vi.stubGlobal("caches", { open: async () => cache });
    vi.stubGlobal("fetch", fetchSpy);

    const result = await hooks().cacheAudioFromNetwork(AUDIO_URL);

    expect(result).toEqual({ status: "already-cached" });
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(cache.put).not.toHaveBeenCalled();
  });
});

describe("listCachedAudioUrls (cache listing / registry reconciliation input)", () => {
  function makeFakeCache(initial: Array<[string, Response]> = []) {
    const store = new Map<string, Response>(initial);
    return {
      entries: store,
      keys: vi.fn(async () =>
        [...store.keys()].map((key) => new Request(key)),
      ),
      match: vi.fn(async (url: string) => store.get(url)),
      put: vi.fn(),
      delete: vi.fn(),
    };
  }

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("returns only lesson and clip paths, sorted, ignoring shell/spike entries", async () => {
    const cache = makeFakeCache([
      ["https://cadencia.test/assets/index-B_oK0YlT.js", new Response("js")],
      ["https://cadencia.test/audio/lessons/lesson-02.mp3", new Response("a")],
      ["https://cadencia.test/audio/clips/w-es.mp3", new Response("c")],
      ["https://cadencia.test/audio/spike/probe.mp3", new Response("s")],
      ["https://cadencia.test/audio/lessons/lesson-01.mp3", new Response("b")],
      ["https://cadencia.test/icons/icon-192.png", new Response("i")],
    ]);
    vi.stubGlobal("caches", { open: async () => cache });

    const urls = await hooks().listCachedAudioUrls();

    // Pathnames only, filtered to lesson audio, sorted deterministically.
    expect(urls).toEqual([
      "/audio/clips/w-es.mp3",
      "/audio/lessons/lesson-01.mp3",
      "/audio/lessons/lesson-02.mp3",
    ]);
  });
});

describe("serveLessonAudio (one playback never mixes sources)", () => {
  const AUDIO_URL = "https://cadencia.test/audio/lessons/lesson-01.mp3";
  const DEVICE_URL = AUDIO_URL + DEVICE_AUDIO_QUERY;
  const ranged = (url: string) =>
    new Request(url, { headers: { Range: "bytes=500-" } });

  function stub(stored: boolean, fetchImpl: () => Promise<Response>) {
    const fetchSpy = vi.fn(fetchImpl);
    vi.stubGlobal("caches", {
      open: async () => ({
        match: async (url: string) =>
          stored && url === AUDIO_URL ? fullResponse(1000) : undefined,
      }),
    });
    vi.stubGlobal("fetch", fetchSpy);
    return fetchSpy;
  }

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("keeps a network playback on the network after the lesson is stored", async () => {
    const fromNetwork = new Response("network", { status: 206 });
    stub(true, async () => fromNetwork);

    expect(await hooks().serveLessonAudio(ranged(AUDIO_URL))).toBe(fromNetwork);
  });

  it("answers a device URL from the stored copy without the network", async () => {
    const fetchSpy = stub(true, async () => new Response("network"));

    const response = await hooks().serveLessonAudio(ranged(DEVICE_URL));

    expect(response.status).toBe(206);
    expect(response.headers.get("Content-Range")).toBe("bytes 500-999/1000");
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("answers 404 for a device URL whose copy is gone", async () => {
    const fetchSpy = stub(false, async () => new Response("network"));

    expect((await hooks().serveLessonAudio(ranged(DEVICE_URL))).status).toBe(404);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("serves the stored copy for a plain URL when the network is down", async () => {
    stub(true, async () => {
      throw new TypeError("offline");
    });

    expect((await hooks().serveLessonAudio(ranged(AUDIO_URL))).status).toBe(206);
  });

  it("mirrors the device query used by the page", () => {
    expect(hooks().DEVICE_AUDIO_QUERY).toBe(DEVICE_AUDIO_QUERY);
  });
});

describe("message-protocol consistency (public/sw.js MSG_TYPES <-> WORKER_MSG_TYPES)", () => {
  it("WORKER_MSG_TYPES mirrors the worker's MSG_TYPES literal set exactly", () => {
    const swValues = Object.values(hooks().MSG_TYPES) as string[];
    const tsValues = Object.values(WORKER_MSG_TYPES);

    // Same values, same cardinality, no duplicates on either side.
    expect(new Set(swValues)).toEqual(new Set(tsValues));
    expect(swValues.length).toBe(tsValues.length);
    expect(new Set(swValues).size).toBe(swValues.length);
    expect(new Set(tsValues).size).toBe(tsValues.length);
  });

  it("keeps each mirrored literal string in sync", () => {
    const sw = hooks().MSG_TYPES;
    expect(WORKER_MSG_TYPES.cacheAudio).toBe(sw.CACHE_AUDIO);
    expect(WORKER_MSG_TYPES.audioCached).toBe(sw.AUDIO_CACHED);
    expect(WORKER_MSG_TYPES.audioCacheFailed).toBe(sw.AUDIO_CACHE_FAILED);
    expect(WORKER_MSG_TYPES.forgetAudio).toBe(sw.FORGET_AUDIO);
    expect(WORKER_MSG_TYPES.audioForgotten).toBe(sw.AUDIO_FORGOTTEN);
    expect(WORKER_MSG_TYPES.listCachedAudio).toBe(sw.LIST_CACHED_AUDIO);
    expect(WORKER_MSG_TYPES.cachedAudioList).toBe(sw.CACHED_AUDIO_LIST);
  });
});

describe("serveClip", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("stores a recording once and then plays it without the network", async () => {
    const stored = new Map<string, Response>();
    const cache = {
      match: async (url: string) => stored.get(url)?.clone(),
      put: async (url: string, response: Response) =>
        void stored.set(url, response),
    };
    const fetchMock = vi.fn(async () => new Response("clip"));
    vi.stubGlobal("caches", { open: async () => cache });
    vi.stubGlobal("fetch", fetchMock);
    const request = { url: "https://cadencia.test/audio/clips/w-es.mp3" };
    const event = { waitUntil: () => {} };

    await hooks().serveClip(request, event);
    const second = await hooks().serveClip(request, event);

    expect(await second.text()).toBe("clip");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
