import { useState } from "react";
import { Link } from "wouter";
import { Capacitor } from "@capacitor/core";
import {
  ArrowCounterClockwise,
  BellSimple,
  CheckCircle,
  DownloadSimple,
  WarningCircle,
} from "@phosphor-icons/react";

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogMedia,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { removeAllDownloads, resetLearningProgress } from "@/lib/maintenance";
import { useDownloadsStore } from "@/stores/downloads-store";
import { useProgressStore } from "@/stores/progress-store";
import { useResumeStore } from "@/stores/resume-store";

/**
 * Settings (docs/PLAN.md P3): destructive maintenance with explicit
 * confirmation dialogs, plus a reminder section that renders ONLY when the
 * native shell is present (Capacitor.isNativePlatform() - detection only;
 * actual scheduling wiring is P4 per ADR 0003).
 */
export default function SettingsPage() {
  const downloads = useDownloadsStore((s) => s.lessons);
  const downloadedCount = Object.keys(downloads).length;

  const [removeDialogOpen, setRemoveDialogOpen] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [removeError, setRemoveError] = useState(false);

  const [resetDialogOpen, setResetDialogOpen] = useState(false);

  const nativeAvailable = Capacitor.isNativePlatform();

  const confirmRemoveDownloads = () => {
    setRemoving(true);
    setRemoveError(false);
    void removeAllDownloads({
      registryLessons: useDownloadsStore.getState().lessons,
      removeRegistryEntries: (ids) =>
        useDownloadsStore.getState().removeLessons(ids),
    })
      .then(() => setRemoveDialogOpen(false))
      .catch(() => setRemoveError(true))
      .finally(() => setRemoving(false));
  };

  const confirmResetProgress = () => {
    resetLearningProgress({
      resetProgress: useProgressStore.getState().resetProgress,
      clearAttempt: useResumeStore.getState().clearAttempt,
    });
    setResetDialogOpen(false);
  };

  return (
    <main className="flex flex-1 flex-col gap-gutter pt-gutter">
      <header className="flex items-center justify-between gap-base">
        <h1 className="text-display">Settings</h1>
        <Link
          href="/"
          className="flex min-h-touch items-center text-body text-accent underline"
        >
          Done
        </Link>
      </header>

      <Card className="shadow-card">
        <CardHeader>
          <CardTitle className="text-heading">Downloads</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-base">
          {/* Count + glyph carry the state; never color alone. */}
          <p className="flex items-center gap-1.5">
            <DownloadSimple size={16} weight="fill" aria-hidden className="shrink-0" />
            {downloadedCount === 0
              ? "No lessons saved for offline yet."
              : `${downloadedCount} ${downloadedCount === 1 ? "lesson" : "lessons"} saved for offline.`}
          </p>

          {downloadedCount > 0 ? (
            <>
              <p className="text-muted-foreground">
                Lessons you play are stored on this device so they keep
                working without a connection.
              </p>
              <AlertDialog
                open={removeDialogOpen}
                onOpenChange={(open) => {
                  if (!removing) {
                    setRemoveDialogOpen(open);
                    if (!open) setRemoveError(false);
                  }
                }}
              >
                <AlertDialogTrigger
                  render={
                    <Button
                      variant="destructive"
                      size="lg"
                      className="min-h-touch self-start whitespace-normal text-left"
                    />
                  }
                >
                  Remove all downloads
                </AlertDialogTrigger>
                <AlertDialogContent>
                  <AlertDialogHeader>
                    <AlertDialogMedia>
                      <DownloadSimple aria-hidden />
                    </AlertDialogMedia>
                    <AlertDialogTitle>Remove all downloads?</AlertDialogTitle>
                    <AlertDialogDescription>
                      Frees storage on this device. Your learning progress is
                      not affected. Lessons save again automatically after you
                      play them online.
                    </AlertDialogDescription>
                  </AlertDialogHeader>
                  {removeError ? (
                    <p
                      role="status"
                      className="flex items-start gap-1.5 text-body"
                    >
                      <WarningCircle
                        size={16}
                        weight="fill"
                        aria-hidden
                        className="mt-0.5 shrink-0"
                      />
                      Couldn't remove everything. Close and try again.
                    </p>
                  ) : null}
                  <AlertDialogFooter>
                    <AlertDialogCancel disabled={removing}>
                      Cancel
                    </AlertDialogCancel>
                    <AlertDialogAction
                      variant="destructive"
                      disabled={removing}
                      onClick={confirmRemoveDownloads}
                    >
                      {removing ? "Removing..." : "Remove downloads"}
                    </AlertDialogAction>
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>
            </>
          ) : (
            <p className="text-muted-foreground">
              Lessons you play are saved for offline automatically, so audio
              keeps working without a connection.
            </p>
          )}
        </CardContent>
      </Card>

      <Card className="shadow-card">
        <CardHeader>
          <CardTitle className="text-heading">Learning progress</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-base">
          <p className="flex items-center gap-1.5">
            <CheckCircle size={16} weight="fill" aria-hidden className="shrink-0" />
            Everything stays on this device.
          </p>
          <p className="text-muted-foreground">
            Resetting clears every lesson completion, review schedule, and
            your current resume point.
          </p>
          <AlertDialog
            open={resetDialogOpen}
            onOpenChange={setResetDialogOpen}
          >
            <AlertDialogTrigger
              render={
                <Button
                  variant="destructive"
                  size="lg"
                  className="min-h-touch self-start whitespace-normal text-left"
                />
              }
            >
              Reset learning progress
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogMedia>
                  <ArrowCounterClockwise aria-hidden />
                </AlertDialogMedia>
                <AlertDialogTitle>Reset learning progress?</AlertDialogTitle>
                <AlertDialogDescription>
                  Every lesson completion and review schedule is cleared, and
                  any lesson you started stops being resumable. This cannot be
                  undone.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Cancel</AlertDialogCancel>
                <AlertDialogAction
                  variant="destructive"
                  onClick={confirmResetProgress}
                >
                  Reset progress
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </CardContent>
      </Card>

      {/* Native-only stub (docs/PLAN.md P3): detection only - reminder
          scheduling itself ships with P4 (ADR 0003). */}
      {nativeAvailable ? (
        <Card className="shadow-card">
          <CardHeader>
            <CardTitle className="text-heading">Daily reminder</CardTitle>
          </CardHeader>
          <CardContent className="flex items-start gap-1.5">
            <BellSimple size={16} aria-hidden className="mt-0.5 shrink-0" />
            <p className="text-muted-foreground">
              Pick a daily practice time and Cadencia will remind you to
              study. Scheduling arrives with the next app update.
            </p>
          </CardContent>
        </Card>
      ) : null}
    </main>
  );
}
