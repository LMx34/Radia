// A light check of notifications that's safe on the live site: the service
// worker is there, the timer's address refuses anyone without its password,
// and Settings shows the notifications section, whose switches save. It uses
// a temporary account (deleted afterwards) and never turns on a real device.
// Usage: node live-notifications-check.mjs <project dir> <out dir>
import { BASE, withEdge } from "./edge-kit.mjs";

const [projectDir, outDir] = process.argv.slice(2);

let failures = 0;
function check(label, passed, detail = "") {
  if (!passed) failures += 1;
  console.log(`${passed ? "PASS" : "FAIL"}  ${label}${detail ? ` (${detail})` : ""}`);
}

await withEdge({ projectDir, outDir }, async (kit) => {
  {
    const response = await fetch(`${BASE}/sw.js`, { redirect: "manual" });
    const text = await response.text();
    check(
      "The service worker is served (logged out too), never kept stale",
      response.status === 200 && (response.headers.get("cache-control") ?? "").includes("no-cache") && text.includes("showNotification"),
      `${response.status} ${response.headers.get("cache-control")}`,
    );
  }
  {
    const response = await fetch(`${BASE}/api/notifications/scheduled`, { method: "POST", headers: { Authorization: "Bearer guess" } });
    const body = await response.json().catch(() => null);
    check(
      "The timer's address refuses a wrong password (and it's the app answering, not the login check)",
      response.status === 401 && body?.error === "Not allowed.",
      `${response.status} ${JSON.stringify(body)}`,
    );
  }

  await kit.goto("/settings", 6000);
  await kit.waitFor(`["off", "unsupported"].includes(document.querySelector("[data-device-state]")?.dataset.deviceState)`, 20000).catch(() => {});
  const text = await kit.evaluate(`document.querySelector("main")?.innerText ?? ""`);
  check(
    "Settings shows Notifications, ready to turn on",
    text.includes("Notifications") && text.includes("Turn on notifications"),
    await kit.evaluate(`document.querySelector("[data-device-state]")?.dataset.deviceState ?? "none"`),
  );
  check(
    "...with the four switches, all on",
    (await kit.evaluate(`[...document.querySelectorAll("[data-switch]")].map((s) => s.getAttribute("aria-checked")).join()`)) ===
      "true,true,true,true",
  );
  await kit.shotFull("settings");
  await kit.clickText('[data-switch="reveal"]', "");
  let saved = false;
  for (let attempt = 0; attempt < 40 && !saved; attempt += 1) {
    const { data } = await kit.admin.from("notification_settings").select("reveal").eq("user_id", kit.userId).maybeSingle();
    saved = data?.reveal === false;
    if (!saved) await new Promise((resolve) => setTimeout(resolve, 500));
  }
  check("A switch saves", saved);

  const problems = kit.takeProblems();
  check("No browser errors or warnings", problems.length === 0, problems.join(" | "));
});

console.log(failures === 0 ? "\nAll live notification checks passed." : `\n${failures} live notification check(s) failed.`);
process.exitCode = failures ? 1 : 0;
