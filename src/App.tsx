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
 */
export default function App() {
  return (
    <Router hook={useHashLocation}>
      <div className="mx-auto flex min-h-[100dvh] w-full max-w-md flex-col px-gutter pb-gutter">
        <Switch>
          <Route path="/" component={HomePage} />
          <Route path="/lesson/:id" component={LessonPlayerPage} />
          <Route path="/settings" component={SettingsPage} />
          <Route path="/spike" component={SpikePage} />
          <Route component={NotFound} />
        </Switch>
      </div>
    </Router>
  );
}
