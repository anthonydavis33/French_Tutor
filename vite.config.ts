import { cloudflare } from "@cloudflare/vite-plugin";
import { defineConfig } from "vite";

// Vitest runs plain unit tests in Node, so it does not need the Workers runtime.
export default defineConfig({
  plugins: process.env.VITEST ? [] : [
    // Progress on this PC is saved in data/. Tests can point this somewhere else.
    cloudflare({ persistState: { path: process.env.TUTOR_DATA ?? "data" } }),
  ],
});
