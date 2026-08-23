import { Link } from "wouter";

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

/**
 * Settings placeholder. Persisted reminder controls arrive with the Capacitor
 * shell (P4); download/progress management with confirmation flows arrives in
 * P3. Nothing here is wired yet.
 */
export default function SettingsPage() {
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
          <CardTitle className="text-heading">Daily reminder</CardTitle>
        </CardHeader>
        <CardContent>
          <p className="text-muted-foreground">
            Reminder scheduling ships with the iOS shell integration (P4).
          </p>
        </CardContent>
      </Card>

      <Card className="shadow-card">
        <CardHeader>
          <CardTitle className="text-heading">Downloads &amp; progress</CardTitle>
        </CardHeader>
        <CardContent>
          <p className="text-muted-foreground">
            Offline lesson removal and progress reset arrive in P3, with
            confirmation for destructive actions.
          </p>
        </CardContent>
      </Card>
    </main>
  );
}
