import { Link, useParams } from "wouter";

import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";

/**
 * Player placeholder for /lesson/:id. The eyes-free player with transport
 * controls, entry reveal and grading lands in P2; this page only proves
 * route params and token-driven layout.
 */
export default function LessonPlayerPage() {
  const params = useParams<{ id: string }>();

  return (
    <main className="flex min-h-[100dvh] flex-1 flex-col gap-gutter pt-gutter">
      <header>
        <Link
          href="/"
          className="flex min-h-touch items-center text-body text-accent underline"
        >
          Back
        </Link>
      </header>

      <Card className="shadow-card">
        <CardContent className="flex flex-col items-center gap-gutter py-gutter text-center">
          <h1 className="text-display">Lesson {params.id}</h1>
          <p className="text-muted-foreground">
            The audio player arrives in P2. Transport controls, entry reveal and
            grading are built on top of the playback spike.
          </p>
          <Button size="lg" className="min-h-touch" disabled>
            Play
          </Button>
        </CardContent>
      </Card>
    </main>
  );
}
