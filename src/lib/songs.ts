import { useEffect, useState } from "react";

/**
 * Song catalog access. The catalog is generated data (scripts/build-songs.py):
 * the words Cadencia can teach, and for each song which of them it uses. It
 * never contains lyrics, only word ids (docs/VOCABULARY.md copyright rule).
 */

export interface SongWord {
  id: string;
  es: string;
  en: string;
  /** Lengths of the two recordings, so a lesson's length is known up front. */
  esSeconds: number;
  enSeconds: number;
}

export interface Song {
  id: string;
  title: string;
  artist: string;
  /** Taught words this song uses, the most repeated first. */
  words: string[];
  /** Length of the spoken title. */
  titleSeconds: number;
  /** Track id on Spotify, when it is known. */
  spotifyId?: string;
}

/** Pauses of the lesson format; the values come from scripts/pipeline/config.py. */
export interface LessonTiming {
  leadInSeconds: number;
  tailSeconds: number;
  recallRatio: number;
  recallMinSeconds: number;
  recallMaxSeconds: number;
  repeatSeconds: number;
  instructionSeconds: number;
  /** The closing lines, without the song title between them. */
  outroSeconds: number;
}

export interface SongCatalog {
  version: number;
  timing: LessonTiming;
  words: SongWord[];
  songs: Song[];
}

export const SONG_CATALOG_URL = "/audio/songs.json";
export const CLIPS_PATH = "/audio/clips/";

const CATALOG_FETCH_TIMEOUT_MS = 8000;

let cached: Promise<SongCatalog> | null = null;

/** Load (and memoise) the catalog. Failures are not cached. */
export function loadSongCatalog(): Promise<SongCatalog> {
  cached ??= fetch(SONG_CATALOG_URL, {
    signal: AbortSignal.timeout(CATALOG_FETCH_TIMEOUT_MS),
  })
    .then((response) => {
      if (!response.ok) {
        throw new Error(`Song catalog request failed: ${response.status}`);
      }
      return response.json() as Promise<SongCatalog>;
    })
    .catch((error: unknown) => {
      cached = null;
      throw error;
    });
  return cached;
}

export type SongCatalogState =
  | { status: "loading" }
  | { status: "ready"; catalog: SongCatalog }
  | { status: "error"; retry: () => void };

export function useSongCatalog(): SongCatalogState {
  const [state, setState] = useState<SongCatalogState>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setState({ status: "loading" });
    loadSongCatalog()
      .then((catalog) => {
        if (!cancelled) setState({ status: "ready", catalog });
      })
      .catch(() => {
        if (!cancelled) {
          setState({ status: "error", retry: () => setAttempt((n) => n + 1) });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [attempt]);

  return state;
}

/** The song on Spotify, or a search for it while its track id is unknown. */
export function spotifyUrl(song: Song): string {
  return song.spotifyId
    ? `https://open.spotify.com/track/${song.spotifyId}`
    : `https://open.spotify.com/search/${encodeURIComponent(`${song.title} ${song.artist}`)}`;
}

/** Lower case without accents, so "corazon" finds "Corazón". */
function searchable(text: string): string {
  return text
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase();
}

export interface ArtistGroup {
  artist: string;
  songs: Song[];
}

/** Songs matching every word of the query, grouped by artist, both A to Z. */
export function findSongs(
  songs: readonly Song[],
  query: string,
): ArtistGroup[] {
  const terms = searchable(query).split(/\s+/).filter(Boolean);
  const groups = new Map<string, Song[]>();
  for (const song of songs) {
    const text = searchable(`${song.title} ${song.artist}`);
    if (!terms.every((term) => text.includes(term))) continue;
    const group = groups.get(song.artist);
    if (group) group.push(song);
    else groups.set(song.artist, [song]);
  }
  return [...groups]
    .map(([artist, found]) => ({
      artist,
      songs: found.sort((a, b) => a.title.localeCompare(b.title, "es")),
    }))
    .sort((a, b) => a.artist.localeCompare(b.artist, "es"));
}
