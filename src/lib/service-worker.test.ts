import { beforeAll, describe, expect, it } from "vitest";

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
