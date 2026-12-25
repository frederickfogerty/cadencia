/*
 * Cadencia service worker (hand-written; no SW plugin - docs/PLAN.md P3).
 *
 * Responsibilities:
 *
 * 1. Lesson audio (/audio/lessons/*.mp3) - cache-ON-FIRST-PLAY. Playback
 *    always streams from the network untouched; IN PARALLEL the app asks
 *    (postMessage) this worker to store a complete copy. Only a fully
 *    buffered, length-verified response is ever written: the body is read
 *    into memory first and committed with a single atomic cache.put(), so an
 *    interrupted/partial download never lands in the cache and never marks a
 *    lesson offline-ready.
 *
 * 2. KNOWN PITFALL (deliberate design): media elements issue Range requests.
 *    The worker NEVER caches the element's ranged traffic. Its caching fetch
 *    is a fresh request that carries no Range header, the full 200 body is
 *    stored keyed by URL, and subsequent Range requests are answered by
 *    slicing the cached full body into a proper 206 (parseRangeHeader +
 *    resolveByteSlice + buildPartialResponse, unit-tested directly).
 *
 *    One playback = ONE source. A media element assembles a lesson from many
 *    Range requests, and browsers abort playback (MEDIA_ERR_NETWORK) when
 *    network bytes are followed by worker-built ones. So the page picks the
 *    source in the URL: the plain path is the network, and the same path
 *    with ?source=device is the stored copy only.
 *
 * 3. Course manifest (/audio/lessons.json) - network-first with cache
 *    fallback: fresh online, readable offline.
 *
 *    The song catalog (/audio/songs.json) works the same way. The word
 *    recordings it refers to (/audio/clips/) are cache-first: the app fetches
 *    them whole, without Range requests, and joins them itself, so a song
 *    lesson that was opened once also opens offline.
 *
 * 4. App shell - runtime-only caching so an installed/offline PWA can boot
 *    far enough to play cached lessons: navigations are network-first with a
 *    cached-shell fallback; hashed /assets and a small static allowlist are
 *    served stale-while-revalidate. Nothing under /audio/spike/ is ever
 *    touched (P0 spike harness must keep its raw network behaviour).
 *
 * Versioning/cleanup: bump CADENCIA_CACHE_VERSION for a new deploy; on
 * activate every previous cadencia-audio / cadencia-shell versioned cache is
 * deleted, so stale audio never outlives a deploy.
 */

"use strict";

/**
 * Bump whenever lesson audio is regenerated: renames both caches; old ones are
 * purged on activate, so no device keeps playing the previous recording.
 */
var CADENCIA_CACHE_VERSION = 2;
var AUDIO_CACHE_NAME = "cadencia-audio-v" + CADENCIA_CACHE_VERSION;
var SHELL_CACHE_NAME = "cadencia-shell-v" + CADENCIA_CACHE_VERSION;

/** Absolute-path prefixes this worker treats as lesson media. */
var LESSON_AUDIO_PREFIX = "/audio/lessons/";
var MANIFEST_PATH = "/audio/lessons.json";
/** Word recordings that the app joins into song lessons. */
var CLIP_PREFIX = "/audio/clips/";
var SONGS_PATH = "/audio/songs.json";
/** Query that asks for the stored copy; mirrored in src/lib/sw-bridge.ts. */
var DEVICE_AUDIO_QUERY = "?source=device";

/**
 * Deadline for network-first fetches (manifest + navigations): a slow or
 * half-open network must not hang boot - after this, the cached copy wins.
 */
var NETWORK_FIRST_DEADLINE_MS = 4000;

/**
 * Budget for one audio caching download. Lessons are ~2.5MB; 120s is a
 * generous ceiling well past any legitimate slow-connection download, and a
 * stalled body must not hold the worker's fetch (and the caller's message
 * round-trip) open indefinitely.
 */
var AUDIO_CACHE_FETCH_BUDGET_MS = 120000;

/** Small immutable shell extras worth keeping for offline boots. */
var STATIC_SHELL_PATHS = [
  "/manifest.webmanifest",
  "/icons/icon-192.png",
  "/icons/icon-512.png",
];

/**
 * Message protocol (correlated via MessageChannel ports, see sw-bridge.ts).
 * Kept as literals mirrored in TypeScript; a shared module would drag the
 * worker into a bundle, which this hand-written setup deliberately avoids.
 */
var MSG_TYPES = {
  CACHE_AUDIO: "cadencia:cache-audio",
  AUDIO_CACHED: "cadencia:audio-cached",
  AUDIO_CACHE_FAILED: "cadencia:audio-cache-failed",
  FORGET_AUDIO: "cadencia:forget-audio",
  AUDIO_FORGOTTEN: "cadencia:audio-forgotten",
  LIST_CACHED_AUDIO: "cadencia:list-cached-audio",
  CACHED_AUDIO_LIST: "cadencia:cached-audio-list",
};

/* -------------------------------------------------------------------------
 * Pure range-request helpers (unit-tested via __cadenciaSwTestHooks).
 * ---------------------------------------------------------------------- */

/**
 * Parse a single-range "bytes=" header.
 * Returns one of:
 *   { kind: "range", start, end }   end is inclusive, or null when open
 *   { kind: "suffix", length }      "bytes=-N" (final N bytes)
 *   null                            malformed / multi-range / inverted -
 *                                   callers IGNORE the header and serve the
 *                                   full 200 body (RFC 9110 allows ignoring).
 */
function parseRangeHeader(header) {
  var match = /^bytes=(\d*)-(\d*)$/.exec(String(header).trim());
  if (!match) return null; // multi-range or foreign units -> ignore
  var rawStart = match[1];
  var rawEnd = match[2];
  if (rawStart === "" && rawEnd === "") return null; // "bytes=-" -> ignore
  if (rawStart === "") return { kind: "suffix", length: Number(rawEnd) };
  var start = Number(rawStart);
  var end = rawEnd === "" ? null : Number(rawEnd);
  // Inverted range is invalid per spec -> the whole header is ignored.
  if (end !== null && end < start) return null;
  return { kind: "range", start: start, end: end };
}

/**
 * Resolve a parsed range against a concrete body size.
 * Returns { start, end } (inclusive) or null when UNSATISFIABLE (caller
 * answers 416). Malformed input never reaches here (parse returns null).
 */
function resolveByteSlice(parsed, size) {
  if (!(size > 0)) return null;
  var start;
  var end;
  if (parsed.kind === "suffix") {
    if (!(parsed.length > 0)) return null; // "bytes=-0" -> unsatisfiable
    start = Math.max(0, size - parsed.length);
    end = size - 1;
  } else {
    if (parsed.start >= size) return null; // beyond the body -> 416
    start = parsed.start;
    end = parsed.end === null ? size - 1 : Math.min(parsed.end, size - 1);
  }
  return { start: start, end: end };
}

/**
 * Answer a Range request from a cached FULL 200 response.
 * Falls back to the cached 200 itself for malformed headers, and to a 416
 * (whose Content-Range is "bytes", an asterisk, then the total size) for
 * unsatisfiable ranges.
 */
function buildPartialResponse(cached, rangeHeader) {
  var parsed = parseRangeHeader(rangeHeader);
  if (!parsed) return Promise.resolve(cached); // ignore -> full 200
  return cached.arrayBuffer().then(function (body) {
    var size = body.byteLength;
    var slice = resolveByteSlice(parsed, size);
    if (!slice) {
      return new Response(null, {
        status: 416,
        statusText: "Range Not Satisfiable",
        headers: { "Content-Range": "bytes */" + size },
      });
    }
    return new Response(body.slice(slice.start, slice.end + 1), {
      status: 206,
      statusText: "Partial Content",
      headers: {
        "Content-Type":
          cached.headers.get("content-type") || "application/octet-stream",
        "Content-Length": String(slice.end - slice.start + 1),
        "Content-Range": "bytes " + slice.start + "-" + slice.end + "/" + size,
        "Accept-Ranges": "bytes",
      },
    });
  });
}

/**
 * Fetch bounded by a deadline: the AbortController fires after deadlineMs,
 * tearing down a half-open connection, and the promise rejects with the
 * abort error so callers can fall back to the cache. The timer is cleared on
 * settle either way.
 */
function fetchWithDeadline(request, init, deadlineMs) {
  var controller = new AbortController();
  var timer = setTimeout(function () {
    controller.abort();
  }, deadlineMs);
  return fetch(request, Object.assign({}, init, { signal: controller.signal }))
    .then(function (response) {
      clearTimeout(timer);
      return response;
    })
    .catch(function (error) {
      clearTimeout(timer);
      throw error;
    });
}

/* -------------------------------------------------------------------------
 * Audio caching (message-driven; never fetch-handler-driven).
 * ---------------------------------------------------------------------- */

/**
 * Store a COMPLETE copy of an audio URL. The caching fetch is deliberately
 * independent of any media-element request: a fresh Request never carries a
 * Range header, so the origin answers the entire 200 body even while the
 * element is streaming ranged chunks. The body is fully buffered and
 * verified against Content-Length BEFORE the single atomic cache.put(), so
 * interrupted downloads discard cleanly instead of poisoning the cache.
 */
function cacheAudioFromNetwork(url) {
  return caches.open(AUDIO_CACHE_NAME).then(function (cache) {
    return cache.match(url).then(function (existing) {
      // Idempotent: a lesson already fully cached needs no second download.
      if (existing && existing.ok) return { status: "already-cached" };

      var response;
      var byteCount;
      // Budget the WHOLE download (headers + body buffering): the abort
      // signal stays armed until the length-verified body is committed, so
      // a stalled download rejects instead of holding the worker's fetch
      // (and the caller's message round-trip) open indefinitely.
      var controller = new AbortController();
      var timer = setTimeout(function () {
        controller.abort();
      }, AUDIO_CACHE_FETCH_BUDGET_MS);

      return fetch(
        new Request(url, { method: "GET", redirect: "follow" }),
        { signal: controller.signal },
      )
        .then(function (fetched) {
          response = fetched;
          if (!fetched.ok || fetched.status !== 200) {
            throw new Error(
              "unexpected response status " +
                fetched.status +
                " for " +
                url,
            );
          }
          // Full buffering is the completeness gate: any network break
          // rejects here, BEFORE anything is written to the cache.
          return fetched.arrayBuffer();
        })
        .then(function (body) {
          byteCount = body.byteLength;
          var declared = response.headers.get("content-length");
          if (declared !== null && Number(declared) !== byteCount) {
            throw new Error(
              "incomplete body for " +
                url +
                ": got " +
                byteCount +
                " of " +
                declared +
                " bytes",
            );
          }
          var headers = new Headers();
          var contentType = response.headers.get("content-type");
          if (contentType) headers.set("Content-Type", contentType);
          headers.set("Content-Length", String(byteCount));
          headers.set("Accept-Ranges", "bytes");
          // Single atomic put of the COMPLETE buffered copy. The original
          // response stream was fully consumed above, which also releases
          // the underlying connection.
          return cache.put(
            new Request(url, { method: "GET" }),
            new Response(body, { status: 200, headers: headers }),
          );
        })
        .then(function () {
          clearTimeout(timer);
          return { status: "stored", bytes: byteCount };
        })
        .catch(function (error) {
          clearTimeout(timer);
          if (error && error.name === "AbortError") {
            throw new Error(
              "audio download aborted after " +
                AUDIO_CACHE_FETCH_BUDGET_MS / 1000 +
                "s: " +
                url,
            );
          }
          throw error;
        });
    });
  });
}

/** Remove specific URLs from the audio cache (settings "remove downloads"). */
function forgetAudio(urls) {
  return caches.open(AUDIO_CACHE_NAME).then(function (cache) {
    return Promise.all(
      (urls || []).map(function (url) {
        return cache.delete(url);
      }),
    ).then(function () {
      return undefined;
    });
  });
}

/** Every audio URL currently cached (drives the downloads registry sync). */
function listCachedAudioUrls() {
  return caches.open(AUDIO_CACHE_NAME).then(function (cache) {
    return cache.keys().then(function (requests) {
      return requests
        .map(function (request) {
          return new URL(request.url).pathname;
        })
        .filter(function (pathname) {
          return (
            pathname.indexOf(LESSON_AUDIO_PREFIX) === 0 ||
            pathname.indexOf(CLIP_PREFIX) === 0
          );
        })
        .sort();
    });
  });
}

/* -------------------------------------------------------------------------
 * Fetch handling.
 * ---------------------------------------------------------------------- */

/**
 * Answer from the stored copy, slicing a manual 206 for Range requests.
 * Resolves undefined when the lesson is not stored.
 */
function matchStoredAudio(request) {
  var url = new URL(request.url);
  return caches.open(AUDIO_CACHE_NAME).then(function (cache) {
    return cache.match(url.origin + url.pathname).then(function (cached) {
      if (!cached) return undefined;
      var rangeHeader = request.headers.get("range");
      if (!rangeHeader) return cached;
      return buildPartialResponse(cached, rangeHeader);
    });
  });
}

/**
 * Device URLs never touch the network and plain URLs never switch to the
 * stored copy while the network answers (see "One playback = ONE source").
 * A missing stored copy is a 404, so the player falls back to the network
 * with a fresh load instead of mixing the two.
 */
function serveLessonAudio(request) {
  if (new URL(request.url).search === DEVICE_AUDIO_QUERY) {
    return matchStoredAudio(request).then(function (stored) {
      return stored || new Response(null, { status: 404 });
    });
  }
  return fetch(request).catch(function (networkError) {
    // Offline: a load that starts here gets the stored copy throughout.
    return matchStoredAudio(request).then(function (stored) {
      if (stored) return stored;
      throw networkError;
    });
  });
}

/** Word recording: the stored copy, or the network's, which is then stored. */
function serveClip(request, event) {
  return caches.open(AUDIO_CACHE_NAME).then(function (cache) {
    return cache.match(request.url).then(function (cached) {
      if (cached) return cached;
      return fetch(request).then(function (fresh) {
        if (fresh.status === 200) {
          event.waitUntil(cache.put(request.url, fresh.clone()));
        }
        return fresh;
      });
    });
  });
}

/** Manifest: fresh when online, cached when offline or slow (deadline). */
function serveManifest(request, event) {
  var cache;
  return caches
    .open(AUDIO_CACHE_NAME)
    .then(function (opened) {
      cache = opened;
      return fetchWithDeadline(
        request,
        undefined,
        NETWORK_FIRST_DEADLINE_MS,
      );
    })
    .then(function (fresh) {
      if (fresh.ok) {
        // waitUntil keeps the worker alive for the cache write.
        event.waitUntil(cache.put(request, fresh.clone()));
      }
      return fresh;
    })
    .catch(function (networkError) {
      // caches.match looks in every cache: the install step keeps its copy in
      // the shell cache, later visits refresh the one in the audio cache.
      return cache.match(request.url).then(function (refreshed) {
        return refreshed || caches.match(request.url);
      }).then(function (cached) {
        if (cached) return cached;
        throw networkError;
      });
    });
}

/** Navigations: network-first (deadline); fall back to the shell offline. */
function serveNavigation(request, event) {
  var cache;
  return caches
    .open(SHELL_CACHE_NAME)
    .then(function (opened) {
      cache = opened;
      return fetchWithDeadline(
        request,
        undefined,
        NETWORK_FIRST_DEADLINE_MS,
      );
    })
    .then(function (fresh) {
      if (fresh.ok) event.waitUntil(cache.put("/", fresh.clone()));
      return fresh;
    })
    .catch(function (networkError) {
      return cache.match("/").then(function (cached) {
        if (cached) return cached;
        throw networkError;
      });
    });
}

/** Hashed assets + static allowlist: stale-while-revalidate. */
function serveStaticAsset(request, event) {
  var cache;
  return caches
    .open(SHELL_CACHE_NAME)
    .then(function (opened) {
      cache = opened;
      return cache.match(request.url);
    })
    .then(function (cached) {
      var refresh = fetch(request)
        .then(function (fresh) {
          if (fresh && fresh.ok) event.waitUntil(cache.put(request, fresh.clone()));
          return fresh;
        })
        .catch(function () {
          return undefined;
        });
      if (cached) return cached; // instant; refresh continues in background
      return refresh.then(function (fresh) {
        if (fresh) return fresh;
        throw new Error("offline and not cached: " + request.url);
      });
    });
}

/** Hashed build assets referenced by the app shell document. */
var SHELL_ASSET_PATTERN = /(?:src|href)="(\/assets\/[^"]+)"/g;

/** Collect "/assets/..." URLs from an index.html string. */
function shellAssetUrls(html) {
  var urls = [];
  var match;
  SHELL_ASSET_PATTERN.lastIndex = 0;
  while ((match = SHELL_ASSET_PATTERN.exec(String(html))) !== null) {
    urls.push(match[1]);
  }
  return urls;
}

/**
 * Install-time shell precache: without this, a learner whose FIRST visit is
 * followed by immediate offline use would have cached lessons but no way to
 * boot the app (runtime caching only sees navigations made while
 * controlled). Fetches the document with cache:"reload" so a deploy's new
 * index.html cannot come back stale from the HTTP cache, stores it, and
 * caches every hashed asset + static extra it references.
 */
function precacheShell() {
  var cache;
  return caches
    .open(SHELL_CACHE_NAME)
    .then(function (opened) {
      cache = opened;
      return fetch("/", { cache: "reload" });
    })
    .then(function (response) {
      if (!response.ok) throw new Error("shell fetch failed");
      return response.text().then(function (html) {
        return cache
          .put(
            "/",
            new Response(html, {
              headers: { "Content-Type": "text/html; charset=utf-8" },
            }),
          )
          .then(function () {
            var urls = shellAssetUrls(html)
              .concat(STATIC_SHELL_PATHS)
              .concat([MANIFEST_PATH, SONGS_PATH]);
            return Promise.all(
              urls.map(function (url) {
                return fetch(url, { cache: "reload" }).then(function (asset) {
                  if (!asset.ok) return undefined; // skip missing extras
                  return cache.put(url, asset);
                });
              }),
            );
          });
      });
    });
}

/* -------------------------------------------------------------------------
 * Lifecycle + wiring (skipped when node imports this file for unit tests).
 * ---------------------------------------------------------------------- */

function isHandledRequest(url, request) {
  if (url.origin !== self.location.origin) return false;
  var pathname = url.pathname;
  if (pathname === MANIFEST_PATH || pathname === SONGS_PATH) return "manifest";
  if (pathname.indexOf(CLIP_PREFIX) === 0) return "clip";
  if (pathname.indexOf(LESSON_AUDIO_PREFIX) === 0) return "audio";
  if (pathname.indexOf("/audio/") === 0) return false; // spike harness etc.
  if (request.mode === "navigate") return "navigation";
  if (
    pathname.indexOf("/assets/") === 0 ||
    STATIC_SHELL_PATHS.indexOf(pathname) !== -1
  ) {
    return "static";
  }
  return false;
}

if (typeof self !== "undefined" && typeof caches !== "undefined") {
  self.addEventListener("install", function (event) {
    // Small, asset-free install besides the shell precache below.
    self.skipWaiting();
    event.waitUntil(
      precacheShell().catch(function () {
        // Best-effort: a failed shell precache must not block activation;
        // runtime caching still fills gaps on later visits.
      }),
    );
  });

  self.addEventListener("activate", function (event) {
    event.waitUntil(
      caches.keys().then(function (names) {
        return Promise.all(
          names.map(function (name) {
            var current = name === AUDIO_CACHE_NAME || name === SHELL_CACHE_NAME;
            if (!current && /^cadencia-(audio|shell)-v\d+$/.test(name)) {
              return caches.delete(name); // old-deploy cleanup
            }
            return undefined;
          }),
        );
      }).then(function () {
        return self.clients.claim();
      }),
    );
  });

  self.addEventListener("message", function (event) {
    var msg = event.data;
    if (!msg || typeof msg !== "object" || msg.type !== String(msg.type)) {
      return;
    }
    var port = event.ports && event.ports[0];

    switch (msg.type) {
      case MSG_TYPES.CACHE_AUDIO: {
        cacheAudioFromNetwork(msg.url)
          .then(function (result) {
            reply(port, {
              type: MSG_TYPES.AUDIO_CACHED,
              id: msg.id,
              url: msg.url,
              alreadyCached: result.status === "already-cached",
              bytes: result.bytes === undefined ? null : result.bytes,
            });
          })
          .catch(function (error) {
            reply(port, {
              type: MSG_TYPES.AUDIO_CACHE_FAILED,
              id: msg.id,
              url: msg.url,
              reason: error && error.message ? error.message : String(error),
            });
          });
        break;
      }
      case MSG_TYPES.FORGET_AUDIO: {
        forgetAudio(msg.urls)
          .then(function () {
            reply(port, {
              type: MSG_TYPES.AUDIO_FORGOTTEN,
              id: msg.id,
              forgotten: (msg.urls || []).length,
            });
          })
          .catch(function (error) {
            reply(port, {
              type: MSG_TYPES.AUDIO_FORGOTTEN,
              id: msg.id,
              forgotten: -1,
              reason: error && error.message ? error.message : String(error),
            });
          });
        break;
      }
      case MSG_TYPES.LIST_CACHED_AUDIO: {
        listCachedAudioUrls()
          .then(function (urls) {
            reply(port, {
              type: MSG_TYPES.CACHED_AUDIO_LIST,
              id: msg.id,
              urls: urls,
            });
          })
          .catch(function () {
            reply(port, {
              type: MSG_TYPES.CACHED_AUDIO_LIST,
              id: msg.id,
              urls: [],
            });
          });
        break;
      }
      default:
        break; // unknown message types are ignored, never crash the worker
    }
  });

  self.addEventListener("fetch", function (event) {
    var request = event.request;
    if (request.method !== "GET") return;
    var url = new URL(request.url);
    var kind = isHandledRequest(url, request);
    switch (kind) {
      case "manifest":
        event.respondWith(serveManifest(request, event));
        break;
      case "clip":
        event.respondWith(serveClip(request, event));
        break;
      case "audio":
        event.respondWith(serveLessonAudio(request));
        break;
      case "navigation":
        event.respondWith(serveNavigation(request, event));
        break;
      case "static":
        event.respondWith(serveStaticAsset(request, event));
        break;
      default:
        break; // anything else passes through untouched
    }
  });
}

function reply(port, message) {
  if (!port) return;
  try {
    port.postMessage(message);
  } catch {
    // Recipient closed (tab navigated away): nothing sensible to do.
  }
}

// Unit-test seam: node imports this file directly (no worker globals), so the
// pure helpers ship to vitest through a global hook instead of `export`
// (classic worker scripts cannot rely on module exports).
if (typeof self === "undefined" || typeof caches === "undefined") {
  globalThis.__cadenciaSwTestHooks = {
    parseRangeHeader: parseRangeHeader,
    serveClip: serveClip,
    resolveByteSlice: resolveByteSlice,
    buildPartialResponse: buildPartialResponse,
    shellAssetUrls: shellAssetUrls,
    // Audio-caching seams (node test hook only): the real shipped functions,
    // exercised against stubbed fetch/caches so atomic-commit and
    // listing/filter behaviour are tested on the exactly-shipped code.
    cacheAudioFromNetwork: cacheAudioFromNetwork,
    listCachedAudioUrls: listCachedAudioUrls,
    serveLessonAudio: serveLessonAudio,
    DEVICE_AUDIO_QUERY: DEVICE_AUDIO_QUERY,
    MSG_TYPES: MSG_TYPES,
    cacheNames: {
      audio: AUDIO_CACHE_NAME,
      shell: SHELL_CACHE_NAME,
      version: CADENCIA_CACHE_VERSION,
    },
  };
}
