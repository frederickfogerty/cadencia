import { useEffect, useState } from "react";
import { Sparkle } from "@phosphor-icons/react";

import {
  initialFactIndex,
  nextFactIndex,
  type SalsaFact,
} from "@/lib/facts";

/** Rotation cadence for the home-screen fact banner. */
const ROTATE_INTERVAL_MS = 8000;

/**
 * Rotating salsa fun-facts banner (docs/PROJECT.md). Facts ship as data on
 * taught entries; the starting index is derived from the UTC date so each
 * session/mount is deterministic, then advances cyclically. The swap is a
 * token-driven fade that collapses to an instant change under
 * prefers-reduced-motion (globals.css). Auto-rotation is deliberately NOT an
 * aria-live region: announcing every 8s would spam screen readers.
 */
export function FunFactsBanner({ facts }: { facts: SalsaFact[] }) {
  const [index, setIndex] = useState(() =>
    initialFactIndex(facts.length, new Date()),
  );

  useEffect(() => {
    if (facts.length <= 1) return;
    const id = window.setInterval(
      () => setIndex((i) => nextFactIndex(i, facts.length)),
      ROTATE_INTERVAL_MS,
    );
    return () => window.clearInterval(id);
  }, [facts.length]);

  if (facts.length === 0) return null;
  const current = facts[index] ?? facts[0]!;

  return (
    <aside
      aria-label="Salsa culture fact"
      className="flex items-start gap-base rounded-lg bg-card p-base shadow-card"
    >
      <Sparkle
        size={20}
        weight="regular"
        aria-hidden
        className="mt-0.5 shrink-0 text-accent"
      />
      <div className="min-w-0">
        <h2 className="text-heading">Salsa fact</h2>
        {/* Keyed remount gives a soft fade between facts. */}
        <p key={current.entryId} className="animate-in fade-in text-body">
          {current.fact}
        </p>
      </div>
    </aside>
  );
}
