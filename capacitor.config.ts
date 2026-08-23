import type { CapacitorConfig } from "@capacitor/cli";

/**
 * Capacitor shell configuration (ADR 0003).
 *
 * The SPA builds to `dist/` (vite) and is copied verbatim into the native
 * projects by `npm run sync`. P0 ships this shell with background audio only;
 * reminders/local-notifications integration lands in P4.
 */
const config: CapacitorConfig = {
  appId: "com.fredfogerty.cadencia",
  appName: "Cadencia",
  webDir: "dist",
};

export default config;
