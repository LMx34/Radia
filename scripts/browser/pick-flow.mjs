// Walks through the song picker like a person would, checking each step.
// Usage: node pick-flow.mjs <project dir> <out dir>
import { BASE, sleep, withEdge } from "./edge-kit.mjs";

const [projectDir, outDir] = process.argv.slice(2);
let failures = 0;
function check(label, passed, detail = "") {
  if (!passed) failures += 1;
  console.log(`${passed ? "PASS" : "FAIL"}  ${label}${detail ? ` (${detail})` : ""}`);
}

await withEdge({ projectDir, outDir }, async (kit) => {
  const resultButtons = `document.querySelectorAll("ul button")`;

  // 1. The picker opens with the search box ready.
  await kit.goto("/pick");
  await kit.shot("pick-empty");
  check("The search box is focused, ready to type", await kit.evaluate(`document.activeElement?.id === "song-search"`));
  check("No pick yet, so no 'Your pick so far' box", !(await kit.evaluate(`document.body.innerText.includes("Your pick so far")`)));

  // 2. Typing searches Spotify after a short pause.
  await kit.click("#song-search");
  await kit.type("brightside");
  await kit.waitFor(`${resultButtons}.length > 0`, 15000);
  const count = await kit.evaluate(`${resultButtons}.length`);
  const first = await kit.evaluate(`${resultButtons}[0].innerText.replace(/\\n/g, " — ")`);
  check("Results appear while typing", count > 0, `${count} results, first: ${first}`);
  check(
    "Results have album covers (loaded within 10s)",
    await kit
      .waitFor(`[...document.querySelectorAll("ul img")].every((img) => img.complete && img.naturalWidth > 0)`, 10000)
      .catch(() => false),
  );
  await kit.shot("pick-results");

  // 3. Choosing a song opens the confirm screen.
  await kit.click("ul li:first-child button");
  await kit.waitFor(`!!document.querySelector("textarea#caption")`);
  check("Choosing a song opens the confirm screen", true, await kit.evaluate(`location.pathname + location.search`));
  check("The big cover loads", await kit.waitFor(`(() => { const img = document.querySelector("main img"); return img && img.complete && img.naturalWidth > 0; })()`).catch(() => false));
  await kit.shot("pick-confirm");

  // 3b. On a phone, writing a caption keeps "Save pick" in view above the
  //     keyboard. (Here: a touch screen whose visible part shrinks to 450px,
  //     as when the keyboard comes up.)
  await kit.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
  await kit.evaluate(`window.scrollTo(0, 0)`);
  await kit.evaluate(`document.querySelector("textarea#caption").focus()`);
  await kit.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 450, deviceScaleFactor: 2, mobile: true });
  await sleep(1500);
  const saveInView = await kit.evaluate(`(() => {
    const save = [...document.querySelectorAll("form button[type=submit]")].find((button) => button.innerText.includes("Save pick"));
    const r = save.getBoundingClientRect();
    const bar = document.querySelector('nav[aria-label="Main"]').getBoundingClientRect().top;
    return { top: Math.round(r.top), bottom: Math.round(r.bottom), visible: Math.round(Math.min(visualViewport.offsetTop + visualViewport.height, bar)) };
  })()`);
  check("Writing a caption on a phone keeps “Save pick” in view above the keyboard", saveInView.top >= 0 && saveInView.bottom <= saveInView.visible, JSON.stringify(saveInView));
  await kit.shot("pick-caption-keyboard");
  await kit.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await kit.send("Emulation.setTouchEmulationEnabled", { enabled: false });
  await kit.evaluate(`document.activeElement?.blur()`);

  // 4. The back gesture returns to the results, with the search kept.
  await kit.evaluate(`history.back()`);
  await kit.waitFor(`!!document.querySelector("#song-search")`);
  check("Going back returns to the results", await kit.evaluate(`document.querySelector("#song-search").value === "brightside" && ${resultButtons}.length > 0`));

  // 5. Choose again, add a caption, save.
  await kit.click("ul li:first-child button");
  await kit.waitFor(`!!document.querySelector("textarea#caption")`);
  const chosenName = await kit.evaluate(`document.querySelector("main h2").innerText`);
  await kit.click("textarea#caption");
  await kit.type("Test caption from the picker");
  check("The caption counter counts", await kit.evaluate(`document.querySelector("#caption-count").innerText === "28/150"`), await kit.evaluate(`document.querySelector("#caption-count").innerText`));
  await kit.click("form button[type=submit]");
  await kit.waitFor(`location.pathname === "/"`, 20000);
  await kit.waitFor(`document.body.innerText.includes("YOUR PICK") || document.body.innerText.includes("Your pick")`, 15000);
  await sleep(1500);
  check("Saving goes back Home, showing the pick", await kit.evaluate(`document.body.innerText.includes(${JSON.stringify(chosenName)})`), chosenName);
  await kit.shot("home-after-save");

  const { data: saved } = await kit.admin.from("picks").select("*").eq("user_id", kit.userId);
  check("Exactly one pick saved in the database", saved?.length === 1, `${saved?.length} rows`);
  const row = saved?.[0];
  check("It has the song and caption", row?.track_name === chosenName && row?.caption === "Test caption from the picker", `${row?.track_name} / ${row?.caption}`);
  check("It's for the upcoming reveal (a Sunday 1pm in Brisbane)", new Intl.DateTimeFormat("en-GB", { timeZone: "Australia/Brisbane", weekday: "long", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(row?.reveal_at)) === "Sunday 13:00" && Date.parse(row?.reveal_at) > Date.now(), row?.reveal_at);
  // (Stage 4) Saving also finds the song's 30-second preview on iTunes.
  check("Saving also finds a 30-second preview from Apple", /^https:\/\/audio-ssl\.itunes\.apple\.com\//.test(row?.preview_url ?? ""), row?.preview_url ?? "none");
  // Saving also works out the cover's main colour, for the Feed's tint.
  check("Saving also works out the album colour", /^#[0-9a-f]{6}$/.test(row?.album_colour ?? ""), row?.album_colour ?? "none");

  // 6. Come back and edit the caption.
  await kit.goto("/pick");
  check("The picker shows 'Your pick so far'", await kit.evaluate(`document.body.innerText.includes("Your pick so far") || document.body.innerText.includes("YOUR PICK SO FAR")`));
  check("The search box isn't focused this time", await kit.evaluate(`document.activeElement?.id !== "song-search"`));
  await kit.shot("pick-with-current");
  await kit.click("section button");
  await kit.waitFor(`!!document.querySelector("textarea#caption")`);
  check("Edit caption starts with the saved caption", await kit.evaluate(`document.querySelector("textarea#caption").value === "Test caption from the picker"`));
  await kit.evaluate(`document.querySelector("textarea#caption").select()`);
  await kit.type("Changed my caption");
  await kit.click("form button[type=submit]");
  await kit.waitFor(`location.pathname === "/"`, 20000);
  await sleep(1500);
  const { data: edited } = await kit.admin.from("picks").select("*").eq("user_id", kit.userId);
  check("Editing updates the same pick", edited?.length === 1 && edited[0].id === row?.id && edited[0].caption === "Changed my caption", `${edited?.length} rows, caption: ${edited?.[0]?.caption}`);
  check("...and keeps its preview", Boolean(row?.preview_url) && edited?.[0]?.preview_url === row?.preview_url);
  check("...and its album colour", Boolean(row?.album_colour) && edited?.[0]?.album_colour === row?.album_colour);

  // 7. Searches that find nothing, and too-short searches.
  await kit.goto("/pick");
  await kit.click("#song-search");
  // (Spotify returns something even for gibberish, but not for a made-up title.)
  await kit.type("track:zzqqxxjjvvkkwwyy");
  await kit.waitFor(`document.body.innerText.includes("No songs found")`, 15000).catch(() => {});
  check("A search with no results says so", await kit.evaluate(`document.body.innerText.includes("No songs found")`));
  const short = await kit.evaluate(`fetch("/api/search?q=a").then((r) => r.json())`);
  check("A one-letter search returns nothing", Array.isArray(short.tracks) && short.tracks.length === 0);

  const problems = kit.takeProblems();
  check("No browser errors or warnings along the way", problems.length === 0, problems.join(" | "));
});

// Logged-out visitors can't use the search.
const response = await fetch(`${BASE}/api/search?q=brightside`, { redirect: "manual" });
const body = await response.json().catch(() => null);
check("Logged-out search gets 'please log in' (401)", response.status === 401 && body?.error === "Please log in again.", `${response.status}`);

console.log(failures === 0 ? "\nAll picker checks passed." : `\n${failures} picker check(s) failed.`);
process.exitCode = failures ? 1 : 0;
