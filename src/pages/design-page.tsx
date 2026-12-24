import type { ReactNode } from "react";
import { ArrowCounterClockwise, Play } from "@phosphor-icons/react";

import { BackButton } from "@/components/back-button";
import { LogoMark, Wordmark } from "@/components/brand/logo";
import { RhythmArt } from "@/components/brand/rhythm-art";
import { LessonCover } from "@/components/lesson-cover";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { Switch } from "@/components/ui/switch";
import { LESSON_SLEEVES, RHYTHMS, type Sleeve } from "@/lib/rhythm";

/**
 * /design - living reference for DESIGN.md. It renders the real tokens and
 * components, so it cannot drift from the app. Not linked from the app.
 */

const SLEEVES: readonly { sleeve: Sleeve; use: string }[] = [
  { sleeve: "guava", use: "Page ground" },
  ...LESSON_SLEEVES.map((sleeve) => ({ sleeve, use: "Lesson sleeve" })),
  { sleeve: "paper", use: "Cards on any sleeve" },
  { sleeve: "ink", use: "Marked and inverted states" },
];

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-gutter">
      <h2 className="border-b-2 border-foreground pb-3 font-display text-title">
        {title}
      </h2>
      {children}
    </section>
  );
}

export default function DesignPage() {
  return (
    <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-14 pt-3 pb-14">
      <header className="flex flex-col gap-4">
        <BackButton />
        <h1 className="font-display text-poster">Design system</h1>
        <p className="max-w-prose">
          Everything here is drawn with the app's own tokens and components.
          The reasoning is in DESIGN.md.
        </p>
      </header>

      <Section title="Logo">
        <div className="flex flex-wrap items-center gap-10">
          <LogoMark className="size-36" />
          <Wordmark />
          <p className="max-w-xs">
            A letter C whose five beads sit on the five hits of the 3-2 son
            clave.
          </p>
        </div>
      </Section>

      <Section title="Sleeves">
        <ul className="grid grid-cols-2 gap-3 md:grid-cols-4">
          {SLEEVES.map(({ sleeve, use }) => (
            <li
              key={sleeve}
              data-sleeve={sleeve}
              className="flex min-h-44 flex-col justify-between rounded-lg border-2 border-border bg-background p-4 text-foreground"
            >
              <span className="flex gap-2">
                <span className="size-8 rounded-full bg-art-shape" />
                <span className="size-8 rounded-full bg-art-hit" />
                <span className="size-8 rounded-full bg-primary" />
              </span>
              <span>
                <span className="block font-display text-title capitalize">
                  {sleeve}
                </span>
                <span className="block text-label text-muted-foreground">
                  {use}
                </span>
              </span>
            </li>
          ))}
        </ul>
      </Section>

      <Section title="Rhythm shapes">
        <ul className="grid grid-cols-2 gap-6 md:grid-cols-5">
          {RHYTHMS.map((rhythm) => (
            <li key={rhythm.id} className="flex flex-col gap-3">
              <RhythmArt rhythm={rhythm} playing className="w-full" />
              <span className="text-center text-label">{rhythm.name}</span>
            </li>
          ))}
        </ul>
        <div className="flex flex-wrap gap-3">
          {[1, 2, 3, 4, 5, 6, 7, 8].map((index) => (
            <LessonCover key={index} index={index} />
          ))}
        </div>
      </Section>

      <Section title="Type">
        <div className="flex flex-col gap-6">
          <p lang="es" className="font-display text-poster">
            ¡Echa pa'lante!
          </p>
          <p lang="es" className="font-display text-display">
            ¿Dónde está mi gente?
          </p>
          <p lang="es" className="font-display text-title">
            guaguancó, tumbao, montuno
          </p>
          <p className="text-heading">Figtree bold for headings</p>
          <p className="max-w-prose">
            Figtree regular for reading. Listen straight through. You review
            the phrases afterwards.
          </p>
          <p className="text-label">Figtree semibold for labels</p>
        </div>
      </Section>

      <Section title="Controls">
        <div className="grid gap-4 md:grid-cols-2">
          {(["paper", "tomato"] as const).map((sleeve) => (
            <Card key={sleeve} sleeve={sleeve}>
              <CardContent className="flex flex-col items-start gap-4">
                <Button size="lg">
                  <Play weight="fill" aria-hidden />
                  Start
                </Button>
                <div className="flex flex-wrap gap-2">
                  <Button>Default</Button>
                  <Button variant="outline">Outline</Button>
                  <Button variant="ghost">Ghost</Button>
                  <Button variant="secondary">
                    <ArrowCounterClockwise weight="bold" aria-hidden />
                    Secondary
                  </Button>
                  <Button variant="destructive">Destructive</Button>
                  <Button disabled>Disabled</Button>
                </div>
                <Switch defaultChecked aria-label="Example switch" />
                <Progress aria-label="Example progress" value={40} />
              </CardContent>
            </Card>
          ))}
        </div>
      </Section>
    </main>
  );
}
