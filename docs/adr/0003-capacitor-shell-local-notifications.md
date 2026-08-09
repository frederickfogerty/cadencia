# Distribution: Capacitor shell on iOS, local notifications only

Cadencia needs **scheduled practice-reminder notifications** ("do today's
lesson"). The web platform cannot deliver this: Web Push requires an
application server (violates the fully-local rule), and the Notification
Triggers API — the proposed scheduled-*local*-notification standard — never
shipped beyond a Chrome origin trial and is unsupported on Safari/iOS. A PWA,
even installed on the home screen, has no way to fire a notification at a
scheduled time while closed.

Decision: wrap the Vite SPA (ADR 0001) in **Capacitor**, **iOS first**, and
distribute via the App Store. Notifications are **local only**, scheduled
on-device with `@capacitor/local-notifications`. No push server, no APNs
integration — the app stays fully local; Capacitor adds a native shell, not a
backend. The same build output keeps shipping to Vercel as an installable PWA.

**Considered options:** Pure PWA (rejected: no scheduled local notifications
on iOS; Web Push needs a backend); a minimal push backend (rejected: breaks
the no-backend rule and adds hosting, keys, and ops for a single-user-scale
app); full native rewrite (rejected: throws away the SPA and doubles the
codebase for zero learner-visible gain); Capacitor (chosen: real local
notifications and native background-audio entitlements, one codebase, web
deployment unaffected).

**Consequences:**

- **Amends ADR 0001's hard gate.** The 10-minute locked-screen playback proof
  moves from "Safari tab *and* installed PWA" to the **Capacitor shell on a
  physical iPhone** (WebView + background audio entitlement). The PWA must
  still work, but the shell is the primary target.
- App Store distribution brings review, signing, and an Apple Developer
  account — accepted.
- Push notifications are out of scope entirely. If server-triggered pushes are
  ever wanted, that is a new ADR and a new architectural era (a backend).
- Android: `cap add android` is deferred; as with the web build, Android is
  untested but never deliberately broken.
- Native capability access goes through Capacitor plugins only — web code
  never imports platform SDKs directly.
