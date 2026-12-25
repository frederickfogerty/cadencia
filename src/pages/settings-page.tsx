import { useState } from "react";
import { Capacitor } from "@capacitor/core";
import { Link } from "wouter";
import {
  ArrowCounterClockwise,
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
import { BackButton } from "@/components/back-button";
import { ReminderSection } from "@/components/reminder-section";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";
import { removeAllDownloads, resetLearningProgress } from "@/lib/maintenance";
import { cn } from "@/lib/utils";
import { useDownloadsStore } from "@/stores/downloads-store";
import { useProgressStore } from "@/stores/progress-store";
import { useResumeStore } from "@/stores/resume-store";
import { useSettingsStore } from "@/stores/settings-store";

/**
 * Settings (docs/PLAN.md P3/P4): destructive maintenance with explicit
 * confirmation dialogs, plus a daily reminder section that renders ONLY when
 * the native shell is present (Capacitor.isNativePlatform() - the scheduling
 * wiring itself lives in ReminderSection / src/lib/reminders.ts per ADR
 * 0003 and docs/P4-REMINDER-CONTRACT.md).
 */
export default function SettingsPage() {
  const downloads = useDownloadsStore((s) => s.lessons);
  const downloadedCount = Object.keys(downloads).length;

  const [removeDialogOpen, setRemoveDialogOpen] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [removeError, setRemoveError] = useState(false);

  const [resetDialogOpen, setResetDialogOpen] = useState(false);

  const skipIntroduction = useSettingsStore((s) => s.skipIntroduction);
  const setSkipIntroduction = useSettingsStore((s) => s.setSkipIntroduction);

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
    <main className="mx-auto flex w-full max-w-xl flex-1 flex-col gap-4 pt-3 pb-8">
      <header className="flex flex-col gap-4 pb-2">
        <BackButton />
        <h1 className="font-display text-display">Settings</h1>
      </header>

      <Card>
        <CardHeader>
          <CardTitle>
            <h2>Playback</h2>
          </CardTitle>
        </CardHeader>
        <CardContent className="flex items-center justify-between gap-4">
          <div className="flex flex-col gap-1">
            <label htmlFor="skip-introduction" className="font-semibold">
              Skip the introduction
            </label>
            <p id="skip-introduction-hint" className="text-muted-foreground">
              Start every lesson at the first word or phrase.
            </p>
          </div>
          <Switch
            id="skip-introduction"
            aria-describedby="skip-introduction-hint"
            checked={skipIntroduction}
            onCheckedChange={setSkipIntroduction}
          />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>
            <h2>Downloads</h2>
          </CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-base">
          {nativeAvailable ? (
            <p className="flex items-center gap-2 font-semibold">
              <CheckCircle size={20} weight="bold" aria-hidden className="shrink-0" />
              Every lesson is built into the app and plays without a connection.
            </p>
          ) : (
            <>
              {/* Count + glyph carry the state; never color alone. */}
              <p className="flex items-center gap-2 font-semibold">
                <DownloadSimple size={20} weight="bold" aria-hidden className="shrink-0" />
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
                          variant="outline"
                          className="mt-2 self-start"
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
                          className="flex items-start gap-2 text-body"
                        >
                          <WarningCircle
                            size={20}
                            weight="bold"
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
            </>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>
            <h2>Learning progress</h2>
          </CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-base">
          <p className="flex items-center gap-2 font-semibold">
            <CheckCircle size={20} weight="bold" aria-hidden className="shrink-0" />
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
                  variant="outline"
                  className="mt-2 self-start"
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

      {/* Native-only section (docs/P4-REMINDER-CONTRACT.md): the web build
          never renders or invokes the notification plugin. */}
      {nativeAvailable ? <ReminderSection /> : null}

      {/* The app has no address bar, so this is the only way to reach the
          locked-screen test (docs/P0-GATE-CHECKLIST.md). Remove it before the
          App Store release. */}
      {nativeAvailable ? (
        <Card>
          <CardHeader>
            <CardTitle>
              <h2>Locked-screen test</h2>
            </CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-base">
            <p className="text-muted-foreground">
              Ten quiet minutes with a soft tone every 30 seconds. Lock your
              phone and check that the tones keep coming.
            </p>
            <Link
              href="/spike"
              className={cn(
                buttonVariants({ variant: "outline" }),
                "mt-2 self-start",
              )}
            >
              Open playback test
            </Link>
          </CardContent>
        </Card>
      ) : null}
    </main>
  );
}
