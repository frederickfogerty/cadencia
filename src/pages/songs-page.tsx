import { useMemo, useState } from "react";
import { Link } from "wouter";
import { Check, MagnifyingGlass } from "@phosphor-icons/react";

import { BackButton } from "@/components/back-button";
import { LoadError } from "@/components/load-error";
import { buttonVariants } from "@/components/ui/button";
import { pluralize } from "@/lib/grading";
import { findSongs, useSongCatalog, type Song } from "@/lib/songs";
import { cn } from "@/lib/utils";
import { useSongsStore } from "@/stores/songs-store";

function SongRow({
  song,
  chosen,
  onToggle,
}: {
  song: Song;
  chosen: boolean;
  onToggle: () => void;
}) {
  return (
    <li className="border-b-2 border-border last:border-b-0">
      <button
        type="button"
        aria-pressed={chosen}
        onClick={onToggle}
        className="flex min-h-touch w-full items-center gap-4 py-3 text-left"
      >
        <span className="min-w-0 flex-1">
          <span lang="es" className="block text-heading wrap-break-word">
            {song.title}
          </span>
          <span className="text-label text-muted-foreground">
            {song.words.length} words to learn
          </span>
        </span>
        <span
          aria-hidden
          className={cn(
            "grid size-8 shrink-0 place-items-center rounded-full border-2 transition-colors duration-(--duration-fast)",
            chosen
              ? "border-primary bg-primary text-primary-foreground"
              : "border-input",
          )}
        >
          {chosen ? <Check size={18} weight="bold" /> : null}
        </span>
      </button>
    </li>
  );
}

/** /songs - choose the songs that lessons take their words from. */
export default function SongsPage() {
  const catalogState = useSongCatalog();
  const favourites = useSongsStore((s) => s.favourites);
  const toggleFavourite = useSongsStore((s) => s.toggleFavourite);
  const [query, setQuery] = useState("");

  const songs =
    catalogState.status === "ready" ? catalogState.catalog.songs : null;
  const groups = useMemo(() => findSongs(songs ?? [], query), [songs, query]);
  const chosenCount =
    songs?.filter((song) => favourites.includes(song.id)).length ?? 0;

  return (
    <main className="mx-auto flex w-full max-w-xl flex-1 flex-col gap-6 pt-3">
      <header className="flex flex-col gap-4">
        <BackButton />
        <h1 className="font-display text-display">Which songs do you love?</h1>
        <p>
          Each lesson teaches you words from one of them, then sends you off to
          listen to it.
        </p>
      </header>

      {catalogState.status === "error" ? (
        <LoadError title="Couldn't load the songs" onRetry={catalogState.retry} />
      ) : null}
      {catalogState.status === "loading" ? (
        <p role="status">Loading songs...</p>
      ) : null}

      {songs ? (
        <>
          <div className="relative">
            <MagnifyingGlass
              size={20}
              weight="bold"
              aria-hidden
              className="pointer-events-none absolute top-1/2 left-4 -translate-y-1/2"
            />
            <input
              type="search"
              aria-label="Search songs and artists"
              placeholder="Song or artist"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              className="h-14 w-full appearance-none rounded-full border-2 border-input bg-transparent pr-4 pl-12 text-body text-foreground placeholder:text-muted-foreground"
            />
          </div>

          <div className="flex flex-col gap-8">
            {groups.map(({ artist, songs: found }) => (
              <section key={artist} aria-label={artist}>
                <h2 className="border-b-2 border-foreground pb-2 font-display text-title">
                  {artist}
                </h2>
                <ul>
                  {found.map((song) => (
                    <SongRow
                      key={song.id}
                      song={song}
                      chosen={favourites.includes(song.id)}
                      onToggle={() => toggleFavourite(song.id)}
                    />
                  ))}
                </ul>
              </section>
            ))}
            {groups.length === 0 ? (
              <p role="status">No song or artist matches that search.</p>
            ) : null}
          </div>

          <footer className="sticky bottom-0 -mx-gutter mt-auto flex items-center justify-between gap-base bg-background px-gutter py-4 sm:mx-0 sm:px-0">
            <p role="status" className="text-label">
              {chosenCount === 0
                ? "Tap a song to choose it"
                : `${chosenCount} ${pluralize(chosenCount, "song")} chosen`}
            </p>
            {chosenCount > 0 ? (
              <Link href="/" className={buttonVariants({ size: "lg" })}>
                Done
              </Link>
            ) : null}
          </footer>
        </>
      ) : null}
    </main>
  );
}
