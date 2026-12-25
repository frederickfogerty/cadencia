import { useState } from "react";
import { ArrowRight } from "@phosphor-icons/react";

import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { initialFactIndex, nextFactIndex, type SalsaFact } from "@/lib/facts";

/**
 * Salsa fun fact (docs/PROJECT.md). Facts ship as data on taught entries. The
 * starting fact is derived from the UTC date, so there is a new one each day;
 * the learner moves on with the button. It never advances by itself: text
 * that changes while someone is reading it is hard to use (WCAG 2.2.2).
 */
export function FunFactsBanner({ facts }: { facts: SalsaFact[] }) {
  const [index, setIndex] = useState(() =>
    initialFactIndex(facts.length, new Date()),
  );

  if (facts.length === 0) return null;
  const current = facts[index] ?? facts[0]!;

  return (
    <aside aria-labelledby="fact-heading">
      <Card>
        <CardContent className="flex flex-col gap-gutter">
          {/* Announced only because the learner asked for a new one. */}
          <div aria-live="polite">
            <div
              key={current.entryId}
              className="flex animate-in flex-col gap-2 duration-(--duration-base) fade-in slide-in-from-bottom-2"
            >
              <h2
                id="fact-heading"
                lang="es"
                className="font-display text-display text-art-shape wrap-break-word"
              >
                {current.es}
              </h2>
              <p className="max-w-prose">{current.fact}</p>
            </div>
          </div>
          {facts.length > 1 ? (
            <Button
              variant="outline"
              className="self-start"
              onClick={() => setIndex((i) => nextFactIndex(i, facts.length))}
            >
              Another salsa fact
              <ArrowRight weight="bold" aria-hidden />
            </Button>
          ) : null}
        </CardContent>
      </Card>
    </aside>
  );
}
