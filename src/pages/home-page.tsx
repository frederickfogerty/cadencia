import { Link } from "wouter";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

/**
 * Course home / lesson list placeholder.
 *
 * P2 replaces this with real lesson states (current / available / completed /
 * resumable) driven by the progress store and the generated lesson manifest.
 * The cards below are inert scaffolding that exercises the design tokens;
 * no lesson content is hardcoded here (AGENTS.md).
 */
export default function HomePage() {
  return (
    <main className="flex flex-1 flex-col gap-gutter pt-gutter">
      <header className="flex items-center justify-between gap-base">
        <h1 className="text-display">Cadencia</h1>
        <Link
          href="/settings"
          className="flex min-h-touch items-center text-body text-accent underline"
        >
          Settings
        </Link>
      </header>

      <section aria-labelledby="lessons-heading" className="flex flex-col gap-base">
        <h2 id="lessons-heading" className="text-heading">
          Your course
        </h2>

        <Card className="shadow-card">
          <CardHeader>
            <CardTitle className="text-heading">Lesson 1</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-base">
            <p className="text-muted-foreground">
              Placeholder card. Lesson data arrives with the P1 pipeline and the
              P2 player.
            </p>
            <Button size="lg" className="min-h-touch" disabled>
              Start
            </Button>
          </CardContent>
        </Card>

        <Card className="shadow-card opacity-70">
          <CardHeader>
            <CardTitle className="text-heading">Lesson 2</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-muted-foreground">Locked until Lesson 1 is done.</p>
          </CardContent>
        </Card>
      </section>

      <footer className="mt-auto pt-gutter">
        <Link
          href="/spike"
          className="flex min-h-touch items-center text-body text-accent underline"
        >
          Open playback spike
        </Link>
      </footer>
    </main>
  );
}
