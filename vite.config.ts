/// <reference types="vitest/config" />
import path from "node:path";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss()],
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
