// Checks profile photos: choosing, changing and removing yours, seeing
// someone else's, and that logged-out visitors can't fetch them.
// Run against the local dev server (TEST database).
// Usage: node photo-flow.mjs <project dir> <out dir>
import { writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { BASE, sleep, withEdge } from "./edge-kit.mjs";

const [projectDir, outDir] = process.argv.slice(2);
const sharp = createRequire(join(projectDir, "package.json"))("sharp");

let failures = 0;
function check(label, passed, detail = "") {
  if (!passed) failures += 1;
  console.log(`${passed ? "PASS" : "FAIL"}  ${label}${detail ? ` (${detail})` : ""}`);
}

// Two landscape "photos" (1200 x 800) and something that isn't a photo.
async function makePhoto(name, left, right) {
  const file = join(outDir, name);
  await sharp({ create: { width: 1200, height: 800, channels: 3, background: left } })
    .composite([{ input: { create: { width: 600, height: 800, channels: 3, background: right } }, left: 600, top: 0 }])
    .jpeg()
    .toFile(file);
  return file;
}

await withEdge({ projectDir, outDir }, async (kit) => {
  if (process.env.RADIA_BASE_URL && !process.env.ALLOW_LIVE) throw new Error("Run this against the local dev server (test database) only.");
  const first = await makePhoto("photo-one.jpg", { r: 199, g: 168, b: 255 }, { r: 255, g: 51, b: 71 });
  const second = await makePhoto("photo-two.jpg", { r: 40, g: 180, b: 120 }, { r: 30, g: 60, b: 200 });
  const notAPhoto = join(outDir, "not-a-photo.jpg");
  writeFileSync(notAPhoto, "this is just text");
  const files = async () => ((await kit.admin.storage.from("avatars").list(kit.userId)).data ?? []).map((f) => f.name);
  const savedPhoto = async () => (await kit.admin.from("profiles").select("avatar_url").eq("id", kit.userId).single()).data?.avatar_url;
  const headerAvatar = `document.querySelector('header a[aria-label="Your profile"] img')`;

  await kit.goto("/settings", 4000);
  check("Settings offers 'Choose a photo'", (await kit.evaluate(`document.querySelector("main").innerText`)).includes("Choose a photo"));

  // Something that isn't a photo is refused politely.
  await kit.chooseFiles('input[type="file"]', [notAPhoto]);
  await kit.waitFor(`document.querySelector("main").innerText.includes("couldn’t read that photo")`, 10000).catch(() => {});
  check("A file that isn't a photo gets a friendly message", (await kit.evaluate(`document.querySelector("main").innerText`)).includes("We couldn’t read that photo"));

  // Choose a photo.
  await kit.chooseFiles('input[type="file"]', [first]);
  await kit.waitFor(`document.querySelector("main").innerText.includes("Photo saved.")`, 20000).catch(() => {});
  check("Choosing a photo saves it", (await kit.evaluate(`document.querySelector("main").innerText`)).includes("Photo saved."));
  const path1 = await savedPhoto();
  check("Your profile points at a photo in your own folder", typeof path1 === "string" && path1.startsWith(`${kit.userId}/`), path1);
  check("Exactly one photo is stored", (await files()).length === 1, JSON.stringify(await files()));
  await kit.waitFor(`(() => { const img = ${headerAvatar}; return img && img.complete && img.naturalWidth > 0; })()`, 10000).catch(() => {});
  const size = await kit.evaluate(`(() => { const img = ${headerAvatar}; return img ? img.naturalWidth + "x" + img.naturalHeight : "no photo"; })()`);
  check("Your photo shows in the top-right corner, cropped square", size === "512x512", size);
  await kit.shot("settings-photo");

  // Change it: the old photo is deleted.
  await kit.chooseFiles('input[type="file"]', [second]);
  await kit.waitFor(`(async () => true)()`, 1000);
  await sleep(500);
  const deadline = Date.now() + 20000;
  let path2 = await savedPhoto();
  while (path2 === path1 && Date.now() < deadline) {
    await sleep(500);
    path2 = await savedPhoto();
  }
  await sleep(1000);
  const afterChange = await files();
  check("Changing your photo replaces the old one", path2 !== path1 && afterChange.length === 1 && path2.endsWith(afterChange[0]), JSON.stringify(afterChange));

  // Logged-out visitors can't fetch it.
  const response = await fetch(`${BASE}/api/avatars/${path2}`, { redirect: "manual" });
  check("Logged-out visitors can't fetch a photo", response.status === 401, `HTTP ${response.status}`);

  // Someone else's photo shows in People.
  const robin = await kit.createExtraPerson("Robin Test");
  const robinPath = `${robin.id}/${crypto.randomUUID()}.jpg`;
  const robinBytes = await sharp(second).resize(512, 512).jpeg().toBuffer();
  await robin.client.storage.from("avatars").upload(robinPath, robinBytes, { contentType: "image/jpeg" });
  await robin.client.from("profiles").update({ avatar_url: robinPath }).eq("id", robin.id);
  await kit.goto("/people", 4000);
  await kit.waitFor(`(() => { const img = document.querySelector('main a[href="/people/${robin.id}"] img'); return img && img.complete && img.naturalWidth > 0; })()`, 10000).catch(() => {});
  check("Other people's photos show in People", await kit.evaluate(`(() => { const img = document.querySelector('main a[href="/people/${robin.id}"] img'); return !!img && img.naturalWidth > 0; })()`));
  await kit.shot("people-photos");

  // Remove yours.
  await kit.goto("/settings", 3000);
  await kit.click("main form button[type=submit]"); // the Remove button is the first form's button
  const removeDeadline = Date.now() + 20000;
  while ((await savedPhoto()) && Date.now() < removeDeadline) await sleep(500);
  await sleep(1500);
  check("Removing your photo clears it and deletes the file", !(await savedPhoto()) && (await files()).length === 0);
  check("Your initial shows again", await kit.evaluate(`!${headerAvatar} && document.querySelector('header a[aria-label="Your profile"]').innerText.trim() === "T"`));

  const problems = kit.takeProblems();
  check("No browser errors or warnings", problems.length === 0, problems.join(" | "));
});

console.log(failures === 0 ? "\nAll photo checks passed." : `\n${failures} photo check(s) failed.`);
process.exitCode = failures ? 1 : 0;
