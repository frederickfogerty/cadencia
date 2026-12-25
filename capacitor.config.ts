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
  ios: {
    // The media session plugin is for Android only (src/lib/media-controls.ts).
    includePlugins: ["@capacitor/app", "@capacitor/local-notifications"],
  },
  plugins: {
    // Android's status bar icon for the daily reminder.
    LocalNotifications: { smallIcon: "ic_stat_cadencia", iconColor: "#D62B17" },
  },
};

export default config;
