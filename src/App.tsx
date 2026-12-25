import { lazy, Suspense, useEffect } from "react";
import { Link, Route, Router, Switch } from "wouter";
import { useHashLocation } from "wouter/use-hash-location";

import { buttonVariants } from "@/components/ui/button";
import HomePage from "@/pages/home-page";
import LessonPlayerPage from "@/pages/lesson-player-page";
import SettingsPage from "@/pages/settings-page";
import SongLessonPage from "@/pages/song-lesson-page";
import SongsPage from "@/pages/songs-page";
import SpikePage from "@/pages/spike-page";

// Reference page for the design system; not linked from the app, so it stays
// out of the main bundle.
const DesignPage = lazy(() => import("@/pages/design-page"));

function NotFound() {
  return (
    <main className="flex flex-1 flex-col items-center justify-center gap-gutter text-center">
      <h1 className="font-display text-display">Page not found</h1>
      <Link href="/" className={buttonVariants({ size: "lg" })}>
        Back to Cadencia
      </Link>
    </main>
  );
}

/** Pages differ in length, so each one opens at its top. */
function ScrollToTop() {
  const [location] = useHashLocation();
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [location]);
  return null;
}

/**
 * App shell: hash routing per ADR 0001. The outer layer clears notches and
 * the iOS home indicator; the inner layer sets the gutters. Each page chooses
 * its own maximum width.
 */
export default function App() {
  return (
    <Router hook={useHashLocation}>
      <ScrollToTop />
      <div className="flex min-h-dvh w-full flex-col pt-safe-top pr-safe-right pb-safe-bottom pl-safe-left">
        <div className="flex w-full flex-1 flex-col px-gutter pb-gutter sm:px-8">
          <Switch>
            <Route path="/" component={HomePage} />
            <Route path="/lesson/:id" component={LessonPlayerPage} />
            <Route path="/songs" component={SongsPage} />
            <Route path="/songs/:id" component={SongLessonPage} />
            <Route path="/settings" component={SettingsPage} />
            <Route path="/design">
              <Suspense fallback={null}>
                <DesignPage />
              </Suspense>
            </Route>
            <Route path="/spike" component={SpikePage} />
            <Route component={NotFound} />
          </Switch>
        </div>
      </div>
    </Router>
  );
}
