import { cloudflare } from "@cloudflare/vite-plugin";
import { defineConfig } from "vite";

// Vitest runs plain unit tests in Node, so it does not need the Workers runtime.
export default defineConfig({
  plugins: process.env.VITEST ? [] : [cloudflare()],
});
