// Runs before `npm run dev` (package.json's "predev"). It stops the dev
// server starting unless the test database's settings are in place, because
// Next.js would otherwise use the live settings in `.env.local`. See
// env-files.mjs.
import { testSettings } from "./env-files.mjs";

testSettings();
console.log("Using the test database's settings (.env.development.local).");
