// Sets up notifications for one Supabase project. It makes the keys for
// signing notifications and the password the database's timer uses to call
// the app, and keeps them in the project's Vault (encrypted). They're never
// printed or saved anywhere else. Running it again changes nothing:
// existing keys are kept, because new ones would stop every device's
// notifications.
//
// On the live project, also give the site's address. That turns on the
// timer's calls to the app (every 15 minutes), which send the Sunday
// reminder and the reveal notification:
//
//   npm run notifications:setup                    (the TEST database)
//   npm run notifications:setup -- --live --site https://radia-omega.vercel.app

import { randomBytes } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parseEnv } from "node:util";
import { createClient } from "@supabase/supabase-js";
import webpush from "web-push";

function readEnvFile(name) {
  const file = fileURLToPath(new URL(`../${name}`, import.meta.url));
  return existsSync(file) ? parseEnv(readFileSync(file, "utf8")) : {};
}
const live = process.argv.includes("--live");
const liveEnv = readEnvFile(".env.local");
const env = live ? liveEnv : { ...liveEnv, ...readEnvFile(".env.development.local") };
const siteIndex = process.argv.indexOf("--site");
const site = siteIndex === -1 ? null : process.argv[siteIndex + 1];

if (!env.NEXT_PUBLIC_SUPABASE_URL || !env.SUPABASE_SECRET_KEY) {
  console.error("The Supabase settings are missing.");
  process.exit(1);
}
const isLive = env.NEXT_PUBLIC_SUPABASE_URL === liveEnv.NEXT_PUBLIC_SUPABASE_URL;
if (site && !isLive) {
  console.error("Only the live project gets a site address (the test project's timer stays quiet).");
  process.exit(1);
}
console.log(`Setting up notifications on the ${isLive ? "LIVE" : "TEST"} database.`);

const admin = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SECRET_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});
const { publicKey, privateKey } = webpush.generateVAPIDKeys();
const { data, error } = await admin.rpc("setup_notifications", {
  p_vapid_public_key: publicKey,
  p_vapid_private_key: privateKey,
  p_cron_secret: randomBytes(32).toString("base64url"),
  p_site_url: site,
});
if (error) {
  console.error(`It didn't work: ${error.message}`);
  process.exit(1);
}
console.log(data);
