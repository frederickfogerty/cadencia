/// <reference types="vitest/config" />
import path from "node:path";
import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

// https://vite.dev/config/
// Dev-only CSP relaxation (review finding S1): index.html ships a strict
// `connect-src 'self'` for production/the iOS shell, which also blocks the
// Vite HMR WebSocket in `npm run dev`. Rewrite the policy in serve mode only;
// production builds keep the strict meta untouched.
const relaxCspForHmr = (): Plugin => ({
  name: "relax-csp-for-hmr",
  apply: "serve",
  transformIndexHtml(html) {
    return html.replace(
      /connect-src 'self';/,
      "connect-src 'self' ws://localhost:* ws://127.0.0.1:*;",
    );
  },
});

export default defineConfig({
  plugins: [react(), tailwindcss(), relaxCspForHmr()],
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "./src"),
    },
  },
  // Unit tests cover the pure progress/resume/status logic. Node environment:
  // stores take injectable storage so no DOM is needed.
  test: {
    include: ["src/**/*.test.{ts,tsx}"],
    environment: "node",
  },
});
