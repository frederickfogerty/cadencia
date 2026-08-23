import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import App from "./App";
import { initOfflineSupport } from "./lib/offline-init";

import "./app/globals.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

// Offline support (docs/PLAN.md P3): production-only so dev/HMR never serves
// stale hashed assets from the runtime shell cache. Fire-and-forget: a
// registration failure must never block the app.
if (import.meta.env.PROD) {
  void initOfflineSupport();
}
