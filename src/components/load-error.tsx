import { WarningCircle } from "@phosphor-icons/react";

import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";

/** Something failed to load: says so and offers the way out. */
export function LoadError({
  onRetry,
  headingLevel: Heading = "h2",
  title = "Couldn't load your course",
}: {
  onRetry: () => void;
  headingLevel?: "h1" | "h2";
  title?: string;
}) {
  return (
    <Card className="w-full max-w-md self-center">
      <CardContent className="flex flex-col items-start gap-base">
        <WarningCircle size={32} weight="fill" aria-hidden />
        <Heading className="font-display text-title">
          {title}
        </Heading>
        <p className="text-muted-foreground">
          Check your connection, then try again.
        </p>
        <Button size="lg" className="mt-2" onClick={onRetry}>
          Try again
        </Button>
      </CardContent>
    </Card>
  );
}
