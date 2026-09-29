import path from "node:path";

import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "src"),
    },
  },
  test: {
    environment: "node",
    // astraupskill/original/ holds byte-identical copies of the PRE-change source,
    // including the old commerce.test.ts. That archived test reseeds the canonical
    // dev.db via `npm run db:push` / `npm run db:seed`, so Vitest must never collect it.
    exclude: ["**/node_modules/**", "**/dist/**", "**/astraupskill/**"],
    fileParallelism: false,
    hookTimeout: 120_000,
    testTimeout: 120_000,
  },
});
