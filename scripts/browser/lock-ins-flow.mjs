// Checks "who's locked in" for the upcoming reveal: on a group's page,
// "2/4 locked in" with a bar in the group's colour and a green ring around
// the photo of each member who's picked (never which song), and on Home a
// line for each of your groups ("Lock Crew: 2/4 locked in"). Pulling down
// to refresh brings in changes; changing a song keeps someone locked in,
// and removing a pick takes them out. Saves screenshots of both pages.
// Run against the local dev server (TEST database).
// Usage: node lock-ins-flow.mjs <project dir> <out dir>
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { sleep, spotifyPick, withEdge } from "./edge-kit.mjs";

const [projectDir, outDir] = process.argv.slice(2);
const { weeklyTimesAround } = await import(pathToFileURL(join(projectDir, "src/features/reveal/weekly-time.ts")).href);
const { REVEAL_SCHEDULE } = await import(pathToFileURL(join(projectDir, "src/config.ts")).href);
const GROUP_COLOURS = { coral: "#ff8a80", tangerine: "#ffab5e", amber: "#ffd166", lime: "#b8f066", mint: "#5eead4", sky: "#67c7ff", blue: "#93a8ff", pink: "#ff8fd8" };
const rgb = (hex) => `rgb(${[1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16)).join(", ")})`;

let failures = 0;
function check(label, passed, detail = "") {
  if (!passed) failures += 1;
  console.log(`${passed ? "PASS" : "FAIL"}  ${label}${detail ? ` (${detail})` : ""}`);
}

await withEdge({ projectDir, outDir }, async (kit) => {
  if (process.env.RADIA_BASE_URL) throw new Error("Run this against the local dev server (test database) only.");
  const { previous, next } = weeklyTimesAround(Date.now(), REVEAL_SCHEDULE);
  const upcoming = new Date(next).toISOString();

  // The group: you and Sam have picked for the next reveal; Alex hasn't;
  // Jo only picked last week. Robin is your friend, not in the group, and
  // has picked: they mustn't show up on the group's page.
  const sam = await kit.createExtraPerson("Sam Test", { friend: false });
  const alex = await kit.createExtraPerson("Alex Test", { friend: false });
  const jo = await kit.createExtraPerson("Jo Test", { friend: false });
  const robin = await kit.createExtraPerson("Robin Test");
  const { data: groupId, error: groupError } = await sam.client.rpc("create_group", { p_name: "Lock Crew" });
  if (groupError) throw new Error(`Couldn't create the group: ${groupError.message}`);
  const { data: group } = await kit.admin.from("groups").select("invite_code, colour").eq("id", groupId).single();
  for (const person of [alex, jo]) await person.client.rpc("join_group", { p_code: group.invite_code });
  await kit.admin.from("group_members").insert({ group_id: groupId, user_id: kit.userId });
  // A second group of yours, just you: it comes first on Home ("A" before "L").
  const { data: otherGroupId } = await sam.client.rpc("create_group", { p_name: "Another Crew" });
  await kit.admin.from("group_members").insert({ group_id: otherGroupId, user_id: kit.userId });
  await sam.client.rpc("leave_group", { p_group_id: otherGroupId });
  // And one with the widest name allowed (30 letters), which mustn't push Home sideways.
  const WIDE_NAME = "W".repeat(30);
  const { data: wideGroupId } = await sam.client.rpc("create_group", { p_name: WIDE_NAME });
  await kit.admin.from("group_members").insert({ group_id: wideGroupId, user_id: kit.userId });
  await sam.client.rpc("leave_group", { p_group_id: wideGroupId });
  const groupColour = rgb(GROUP_COLOURS[group.colour] ?? GROUP_COLOURS.blue);

  const samsSong = await spotifyPick("Dreams Fleetwood Mac");
  const { data: samsPick, error: samError } = await sam.client
    .from("picks")
    .insert({ reveal_at: upcoming, ...samsSong })
    .select("id")
    .single();
  if (samError) throw new Error(`Couldn't add Sam's pick: ${samError.message}`);
  const robinsSong = await spotifyPick("Blinding Lights The Weeknd");
  const alexsSong = await spotifyPick("Watermelon Sugar Harry Styles"); // picked later on
  const others = [
    { user_id: kit.userId, reveal_at: upcoming, ...(await spotifyPick("Golden Hour JVKE")) },
    { user_id: robin.id, reveal_at: upcoming, ...robinsSong },
    { user_id: jo.id, reveal_at: new Date(previous).toISOString(), ...(await spotifyPick("Bohemian Rhapsody Queen")) },
  ];
  for (const row of others) {
    const { error } = await kit.admin.from("picks").insert(row);
    if (error) throw new Error(`Couldn't add a pick: ${error.message}`);
  }

  // A phone-sized touch screen, for pulling down to refresh.
  await kit.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
  await kit.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  async function pullDown() {
    await kit.evaluate("window.scrollTo(0, 0)");
    await sleep(300);
    await kit.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: 195, y: 260 }] });
    for (let step = 1; step <= 12; step += 1) {
      await kit.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: 195, y: 260 + (220 * step) / 12 }] });
      await sleep(16);
    }
    await kit.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  }
  const waitUntil = async (test, timeoutMs = 15000) => {
    const started = Date.now();
    while (Date.now() - started < timeoutMs) {
      if (await test()) return true;
      await sleep(200);
    }
    return false;
  };
  const count = () => kit.evaluate(`document.querySelector("[data-lock-ins]")?.dataset.lockIns ?? null`);
  const ringed = (person) => kit.evaluate(`!!document.querySelector('li[data-member="${person.id}"] [data-locked-in]')`);
  const homeLine = (name) => kit.evaluate(`document.querySelector('[data-home-lock-ins="${name}"]')?.innerText ?? null`);

  console.log("The group's page");
  await kit.goto(`/groups/${groupId}`);
  await kit.waitFor(`!!document.querySelector("[data-lock-ins]")`, 30000);
  check("It says 2/4 locked in", (await count()) === "2/4", await count());
  check("...in words: \"2/4 locked in\"", (await kit.evaluate(`document.querySelector("[data-lock-ins]").innerText`)).includes("2/4 locked in"));
  const bar = await kit.evaluate(`(() => {
    const fill = document.querySelector("[data-lock-ins-bar]");
    const track = fill.parentElement;
    return { share: fill.getBoundingClientRect().width / track.getBoundingClientRect().width, colour: getComputedStyle(fill).backgroundColor };
  })()`);
  check("The bar is half full", Math.abs(bar.share - 0.5) < 0.02, bar.share.toFixed(2));
  check("...in the group's colour", bar.colour === groupColour, `${bar.colour} vs ${groupColour}`);
  check("Sam (picked) has the green ring", await ringed(sam));
  check("...and so do you (picked)", await ringed({ id: kit.userId }));
  check("Alex (not picked) looks normal", !(await ringed(alex)));
  check("Jo (only picked last week) looks normal", !(await ringed(jo)));
  check(
    "The ring is green and glows",
    (await kit.evaluate(`getComputedStyle(document.querySelector('li[data-member="${sam.id}"] [data-locked-in]')).boxShadow`)).includes("rgb(74, 222, 128)"),
  );
  check(
    "Screen readers hear \"locked in\" for Sam only",
    (await kit.evaluate(`document.querySelector('li[data-member="${sam.id}"]').textContent`)).includes("(locked in)") &&
      !(await kit.evaluate(`document.querySelector('li[data-member="${alex.id}"]').textContent`)).includes("locked in"),
  );
  {
    const html = await kit.evaluate("document.documentElement.outerHTML");
    check(
      "The page never contains Sam's song (not even hidden in its data)",
      !html.includes(samsSong.track_name) && !html.includes(samsSong.spotify_track_id),
    );
    // What pulling down to refresh fetches isn't in the page above, so check it too.
    const refreshData = await kit.evaluate(`fetch(location.pathname, { headers: { RSC: "1" } }).then((response) => response.text())`);
    check(
      "...nor in the data the page fetches when refreshing",
      refreshData.includes("Lock Crew") && !refreshData.includes(samsSong.track_name) && !refreshData.includes(samsSong.spotify_track_id),
      `${refreshData.length} characters`,
    );
  }
  check("Robin (your friend, not in the group) isn't on it", !(await kit.evaluate(`document.body.innerText.includes("Robin Test")`)));
  await kit.shot("1-group-page");

  console.log("\nPulling down to refresh");
  await kit.evaluate("window.__sameApp = true");
  await alex.client.from("picks").insert({ reveal_at: upcoming, ...alexsSong });
  await sleep(500);
  check("Alex's pick doesn't show before pulling", (await count()) === "2/4");
  await pullDown();
  check("After pulling: 3/4 locked in", await waitUntil(async () => (await count()) === "3/4"), await count());
  check("...and Alex has the ring now", await waitUntil(() => ringed(alex)));
  check("...without reloading the app", await kit.evaluate("window.__sameApp === true"));

  await sam.client.from("picks").update({ ...(await spotifyPick("Golden Hour JVKE")), caption: "Changed my mind" }).eq("id", samsPick.id);
  await kit.goto(`/groups/${groupId}`);
  await kit.waitFor(`!!document.querySelector("[data-lock-ins]")`, 30000);
  check("Changing your song keeps you locked in (still 3/4, Sam ringed)", (await count()) === "3/4" && (await ringed(sam)), await count());

  await sam.client.from("picks").delete().eq("id", samsPick.id);
  await pullDown();
  check("Removing a pick takes them out: 2/4", await waitUntil(async () => (await count()) === "2/4"), await count());
  check("...and Sam's ring is gone", await waitUntil(async () => !(await ringed(sam))));

  console.log("\nHome");
  await kit.goto("/");
  await kit.waitFor(`!!document.querySelector('[data-home-lock-ins="Lock Crew"]')`, 30000);
  check("A line for the group: \"Lock Crew: 2/4 locked in\"", (await homeLine("Lock Crew")) === "Lock Crew: 2/4 locked in", await homeLine("Lock Crew"));
  check(
    "...with the group's name in its colour",
    (await kit.evaluate(`getComputedStyle(document.querySelector('[data-home-lock-ins="Lock Crew"] span')).color`)) === groupColour,
  );
  check("...and it opens the group's page", (await kit.evaluate(`document.querySelector('[data-home-lock-ins="Lock Crew"]').getAttribute("href")`)) === `/groups/${groupId}`);
  check(
    "A line for each of your groups, by name",
    (await kit.evaluate(`[...document.querySelectorAll("[data-home-lock-ins]")].map((line) => line.dataset.homeLockIns).join()`)) === `Another Crew,Lock Crew,${WIDE_NAME}`,
  );
  check(
    "A very wide group name is cut off, and doesn't push Home sideways",
    (await kit.evaluate("document.documentElement.scrollWidth <= window.innerWidth")) &&
      (await kit.evaluate(`(() => { const line = document.querySelector('[data-home-lock-ins="${WIDE_NAME}"]'); return line.scrollWidth > line.clientWidth && line.getBoundingClientRect().right <= window.innerWidth; })()`)),
    String(await kit.evaluate("document.documentElement.scrollWidth")),
  );
  check("Another Crew (just you, picked): 1/1", (await homeLine("Another Crew")) === "Another Crew: 1/1 locked in", await homeLine("Another Crew"));
  {
    const html = await kit.evaluate("document.documentElement.outerHTML");
    check(
      "Home never shows other people's songs (Alex's or Robin's)",
      [alexsSong, robinsSong].every((song) => !html.includes(song.track_name) && !html.includes(song.spotify_track_id)),
    );
  }
  await kit.shot("2-home");

  await jo.client.from("picks").insert({ reveal_at: upcoming, ...(await spotifyPick("Dreams Fleetwood Mac")) });
  await pullDown();
  check("Pulling down on Home brings it up to date: 3/4", await waitUntil(async () => (await homeLine("Lock Crew")) === "Lock Crew: 3/4 locked in"), await homeLine("Lock Crew"));

  const problems = kit.takeProblems().filter((problem) => !problem.includes("404"));
  check("No errors on the pages", problems.length === 0, problems.join(" | "));
});

console.log(failures === 0 ? "\nAll lock-in checks passed." : `\n${failures} lock-in check(s) failed.`);
process.exitCode = failures === 0 ? 0 : 1;
