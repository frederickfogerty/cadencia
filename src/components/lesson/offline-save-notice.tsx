import { CircleNotch, DownloadSimple, WarningCircle } from "@phosphor-icons/react";

import { Button } from "@/components/ui/button";
import type { OfflineSaveController } from "@/hooks/use-save-lesson-offline";

/**
 * Cache-on-first-play feedback under the transport (docs/PLAN.md P3).
 *
 * Rendered ONLY outside playback: while audio plays the page stays purely
 * eyes-free (docs/PLAN.md P2) - streaming never depends on this write, so
 * its result waits until the learner looks at the screen again.
 *
 * Failure keeps the explicit retry affordance required by P3 ("cache failure
 * falls back to uncached network playback with a retry affordance"): the
 * lesson still played from the network, and "Try again" re-asks the worker
 * to store it.
 */
export function OfflineSaveNotice({
  controller,
}: {
  controller: OfflineSaveController;
}) {
  const { status, retry } = controller;

  if (status === "idle") return null;

  return (
    <div className="flex flex-col items-center gap-base text-center">
      {status === "saving" ? (
        // Polite live region: the state changes without any learner action.
        <p
          role="status"
          className="flex items-center justify-center gap-1.5 text-body text-muted-foreground"
        >
          <CircleNotch
            size={16}
            aria-hidden
            className="shrink-0 animate-spin"
          />
          Saving for offline...
        </p>
      ) : null}

      {status === "ready" ? (
        <p className="flex items-center justify-center gap-1.5 text-body text-muted-foreground">
          <DownloadSimple size={16} weight="fill" aria-hidden className="shrink-0" />
          Saved for offline
        </p>
      ) : null}

      {status === "failed" ? (
        <>
          <p
            role="status"
            className="flex items-center justify-center gap-1.5 text-body text-muted-foreground"
          >
            <WarningCircle
              size={16}
              aria-hidden
              className="shrink-0 align-[-0.2em]"
            />
            Couldn't save for offline
          </p>
          {/* Glyph + text carry severity (never color alone), and the copy
              makes clear playback itself was unaffected. */}
          <p className="max-w-[28rem] text-body text-muted-foreground">
            You can keep listening online. Trying again stores the lesson for
            offline play.
          </p>
          <Button
            variant="outline"
            size="lg"
            className="min-h-touch"
            onClick={retry}
          >
            Try again
          </Button>
        </>
      ) : null}
    </div>
  );
}
