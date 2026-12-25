import { Capacitor } from "@capacitor/core";

/**
 * Android's back button and gesture: go back a page, and on the first page
 * put the app in the background like other Android apps. Without this the
 * first page would ignore it.
 */
export async function initAndroidBack(): Promise<void> {
  if (Capacitor.getPlatform() !== "android") return;
  const { App } = await import("@capacitor/app");
  await App.addListener("backButton", ({ canGoBack }) => {
    if (canGoBack) window.history.back();
    else void App.minimizeApp();
  });
}
