import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// Unit tests for the app's server code (npm test). They run in Node with
// stand-ins for Supabase and Next.js, so they need no database or dev server.
// The other test scripts in scripts/tests/ talk to real services instead.

// On Windows, a terminal opened as c:\ rather than C:\ makes Vitest load
// itself twice ("failed to find the runner"), so the drive letter is always
// written in capitals.
const capitalDrive = (path: string) => path.replace(/^[a-z]:/, (drive) => drive.toUpperCase());
const here = (path: string) => capitalDrive(fileURLToPath(new URL(path, import.meta.url)));

export default defineConfig({
  root: here("./"),
  resolve: {
    alias: [
      { find: /^@\//, replacement: here("./src/") },
      // The real package throws outside React Server Components.
      { find: /^server-only$/, replacement: here("./scripts/tests/unit/support/empty.ts") },
    ],
  },
  test: {
    environment: "node",
    include: ["scripts/tests/unit/**/*.test.ts"],
    setupFiles: [here("./scripts/tests/unit/support/setup.ts")],
    clearMocks: true,
    restoreMocks: true,
    unstubEnvs: true,
    unstubGlobals: true,
  },
});
