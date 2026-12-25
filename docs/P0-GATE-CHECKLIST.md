# P0 Gate Checklist — locked-screen playback proof

ADR-0003 amends ADR-0001's hard gate: the 10-minute continuous locked-screen
playback proof moved from "Safari tab *and* installed PWA" to the **Capacitor
shell on a physical iPhone**. That shell check is the gate — no player UI work
(P2) starts before it passes. The Safari-tab and installed-PWA checks are still
required, but as **non-gating** web compatibility checks.

The spike harness is the `/spike` page (in the app: Settings → "Open playback test"): a plain
native `<audio>` element playing `public/audio/spike/spike-10min.mp3` — ten
minutes of near-silence with a soft tone burst every 30 seconds, so you can
confirm by ear that playback never stopped while the screen was locked.

---

## 1. Prerequisites

This repo's shell was scaffolded on a Command-Line-Tools-only machine (no full
Xcode, no CocoaPods — Capacitor 8 uses Swift Package Manager, so no pods are
involved). Everything native from here on needs an **Xcode machine**:

| Requirement | Notes |
| --- | --- |
| macOS with full Xcode | Xcode 16.4+ recommended (Capacitor 8 / swift-tools 5.9). Command Line Tools alone cannot build iOS. |
| Physical iPhone | Simulators do not lock/lock-screen-test realistically and skip audio-session behaviour. iOS 16.4+ per ADR-0001. |
| Apple ID for signing | A free personal team suffices for a device run (7-day provisioning). Paid Apple Developer account is only needed at P4 store preparation. |
| Node 20+ / npm | For `npm run sync`. |

Signing notes:

- Open `ios/App/App.xcodeproj` → target **App** → **Signing & Capabilities** →
  tick *Automatically manage signing*, pick your Team.
- Bundle id is `com.fredfogerty.cadencia` (`capacitor.config.ts`). Personal
  teams accept any bundle id; if you hit a collision with an existing App ID,
  append a suffix locally (e.g. `.dev`) — do not commit that change.
- First device run: on the iPhone confirm **Settings → General → VPN & Device
  Management** trusts your developer certificate.

## 2. Build & install (on the Xcode machine)

```bash
npm install
npm run sync        # vite build + cap sync ios: copies dist/ into ios/App/App/public
npm run ios         # or: open ios/App/App.xcodeproj
```

Xcode resolves the SPM dependencies (`capacitor-swift-pm` 8.5.0) on first
build — needs network. Then:

1. Select your iPhone as the run destination.
2. Product ▸ Run (⌘R).
3. If signing blocks the build, fix per §1 and re-run.

## 3. GATING CHECK — Capacitor shell, locked screen

1. Launch Cadencia on the iPhone.
2. Settings → **Open playback test** (route `#/spike`; the link only shows in
   the native app).
3. Confirm the spike audio loaded: Total reads `10:00`, no "Audio unavailable"
   card.
4. Press play; confirm the first tone sounds within a second.
5. **Lock the screen immediately** after pressing play.
6. Leave the phone locked and untouched for the full 10 minutes.
7. Listen for the soft tone every ~30 seconds (bursts at 0:00, 0:30, … 9:30 —
   20 in total).

**Pass criteria (all required):**

- [ ] Playback did **not** pause when the screen locked (tones continue).
- [ ] Tones audible across all ten minutes — i.e. still hearing bursts past
      9:30, with the final minute's tones present.
- [ ] After unlocking, Elapsed shows ~10:00 (or wherever real playback is),
      matching wall-clock time since play — proving continuous playback rather
      than stop-on-lock plus silent catch-up.
- [ ] Lock-screen controls appear (title "Playback spike", album "Cadencia")
      and play/pause from the lock screen works.

**Record the outcome** (date, device, iOS version, pass/fail) in the P0 issue
on `frederickfogerty/cadencia` before starting any P2 player work.

### Troubleshooting

- **Playback pauses the moment the screen locks.**
  `ios/App/App/Info.plist` must contain `UIBackgroundModes` → `audio`
  (committed). Verify it survived any Xcode-side edits, re-run `npm run sync`,
  rebuild.
- **Audio muted while phone rings normally otherwise.** WKWebView may honour
  the ring/silent switch. Flip the switch to ring mode and retry. If the gate
  still fails only because of the silent switch, the fallback is forcing the
  audio session to playback category in `AppDelegate.swift`
  (`AVAudioSession.sharedInstance().setCategory(.playback)`) — make that change
  deliberately and commit it with a note; do not pre-apply it speculatively.
- **Elapsed freezes while locked but tones continue.** Expected: WKWebView
  throttles JS/timer events in background, but `currentTime` resyncs from the
  element on unlock. Judge continuity by the tones + final elapsed time.
- **"Audio unavailable" card.** The mp3 didn't get copied into
  `ios/App/App/public/audio/spike/` — run `npm run sync` (it regenerates
  `dist/` including `public/audio/spike/`) and rebuild.

## 4. NON-GATING web compatibility checks

Same `/spike` page, two contexts. Record results; failure here does **not**
block P2 (ADR-0003 amendment), but must be noted.

- [ ] **Safari tab:** open the deployed site (Vercel) or `npm run dev` from a
      phone on the same network → `#/spike` → play → lock → confirm the same
      10-minute continuity. Note: iOS may suspend the tab more aggressively
      than a home-screen app; note what happened either way.
- [ ] **Installed PWA:** add to Home Screen from Safari, launch standalone,
      repeat the locked-screen test. MediaSession artwork should show the
      Cadencia icon.

## 5. What was already verified headlessly (no Xcode)

Verified on the scaffolding machine (see git history):

- `npx tsc --noEmit` clean, including `capacitor.config.ts`.
- `npm run build` passes; `npx cap sync ios` completes without error.
- Spike mp3: ffprobe reports exactly `600.000000 s`, `64000 bit_rate`,
  `channels=1`; silencedetect finds exactly 20 bursts on the 30 s grid.
- `UIBackgroundModes = ["audio"]` present in `ios/App/App/Info.plist`
  (`plutil -lint` OK) and survives `cap sync`.

---

# P4 on-device additions — reminders & hardened shell

The web app is complete through P3; these are the shell-side checks for the
P4 native integration (`@capacitor/local-notifications` via SPM, restrictive
CSP in `index.html`). Full UI contract: [P4-REMINDER-CONTRACT.md](P4-REMINDER-CONTRACT.md).
Run after §2 build & install:

## 6. Reminders permission & scheduling flow

Settings → *Daily reminder* (section is visible only in the native shell):

- [ ] Toggle ON → permission prompt appears **only then** (not at app launch).
- [ ] Grant + set time ~2 min ahead → success confirmation appears; notification
      fires at the set time while app is backgrounded.
- [ ] Deny the prompt → toggle stays off, inline explanation shown, no crash.
- [ ] Enable, then Settings → Notifications → Cadencia → off; foreground/background
      the app → recovery notice with iOS Settings instructions appears (resume-time
      `areEnabled()`/permission re-check).
- [ ] Toggle OFF → cancellation confirmed; `getPending()` empty (Xcode console or
      next enable shows clean reschedule).
- [ ] Change time while enabled → reschedule confirmed, fires at new time only.

## 7. Hardened-shell sanity

- [ ] With CSP meta active: app boots, all four routes render, audio plays,
      images/icons load — no CSP violation reports in Xcode/Safari Web Inspector
      console.
- [ ] External links (if any) open out of the app, never navigate the WebView.
- [ ] Locked-screen playback still passes §3 with the notifications plugin
      present (re-run the 10-minute gate once after plugin addition).
