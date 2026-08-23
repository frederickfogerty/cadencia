import { Route, Router, Switch } from "wouter";
import { useHashLocation } from "wouter/use-hash-location";

import HomePage from "@/pages/home-page";
import LessonPlayerPage from "@/pages/lesson-player-page";
import SettingsPage from "@/pages/settings-page";
import SpikePage from "@/pages/spike-page";

function NotFound() {
  return (
    <main className="flex min-h-[100dvh] flex-col items-center justify-center gap-base p-gutter text-center">
      <p className="text-display">Page not found</p>
      <a href="#/" className="text-body text-accent underline">
        Back to Cadencia
      </a>
    </main>
  );
}

/**
 * App shell: hash routing per ADR 0001, single centered column sized for
 * ~400px touch viewports (desktop renders the same column, wider margins).
 *
 * Safe-area padding (P3) lives on the outer layer so the column stays
 * centered while content clears notches and the iOS home indicator in both
 * orientations; the inner layer keeps the DESIGN.md gutter.
 */
export default function App() {
  return (
    <Router hook={useHashLocation}>
      <div className="flex min-h-[100dvh] w-full flex-col pt-safe-top pr-safe-right pb-safe-bottom pl-safe-left">
        <div className="mx-auto flex w-full max-w-md flex-1 flex-col px-gutter pb-gutter">
          <Switch>
            <Route path="/" component={HomePage} />
            <Route path="/lesson/:id" component={LessonPlayerPage} />
            <Route path="/settings" component={SettingsPage} />
            <Route path="/spike" component={SpikePage} />
            <Route component={NotFound} />
          </Switch>
        </div>
      </div>
    </Router>
  );
}
