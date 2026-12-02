// Checks "who's locked in" for the upcoming reveal (never which song): on a
// group's page, "2/4 locked in" with a bar in the group's colour and a green
// ring around the photo of each member who's picked; on People, the same
// ring around each friend who's picked; and on Home, "2 of your friends have
// locked in their song of the week!", or a nudge when none have. Pulling
// down to refresh brings in changes; changing a song keeps someone locked
// in, and removing a pick takes them out. Saves screenshots of each page.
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
  // Jo only picked last week. Robin and Casey are your friends, not in the
  // group: Robin has picked, Casey hasn't (yet). Neither may show up on the
  // group's page, and the group-mates aren't your friends.
  const sam = await kit.createExtraPerson("Sam Test", { friend: false });
  const alex = await kit.createExtraPerson("Alex Test", { friend: false });
  const jo = await kit.createExtraPerson("Jo Test", { friend: false });
  const robin = await kit.createExtraPerson("Robin Test");
  const casey = await kit.createExtraPerson("Casey Test");
  const { data: groupId, error: groupError } = await sam.client.rpc("create_group", { p_name: "Lock Crew" });
  if (groupError) throw new Error(`Couldn't create the group: ${groupError.message}`);
  const { data: group } = await kit.admin.from("groups").select("invite_code, colour").eq("id", groupId).single();
  for (const person of [alex, jo]) await person.client.rpc("join_group", { p_code: group.invite_code });
  await kit.admin.from("group_members").insert({ group_id: groupId, user_id: kit.userId });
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
  const friendRinged = (person) => kit.evaluate(`!!document.querySelector('li[data-friend="${person.id}"] [data-locked-in]')`);
  const friendsLine = () =>
    kit.evaluate(`(() => {
      const line = document.querySelector("[data-friends-locked-in]");
      return line ? { text: line.innerText, href: line.getAttribute("href"), green: getComputedStyle(line.querySelector("span")).color } : null;
    })()`);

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

  console.log("\nPeople (your friends)");
  await kit.goto("/people");
  await kit.waitFor(`!!document.querySelector('li[data-friend="${robin.id}"]')`, 30000);
  check("Robin (a friend who's picked) has the green ring", await friendRinged(robin));
  check("Casey (a friend who hasn't) looks normal", !(await friendRinged(casey)));
  check(
    "Screen readers hear \"locked in\" for Robin only",
    (await kit.evaluate(`document.querySelector('li[data-friend="${robin.id}"]').textContent`)).includes("(locked in)") &&
      !(await kit.evaluate(`document.querySelector('li[data-friend="${casey.id}"]').textContent`)).includes("locked in"),
  );
  check("Group-mates who aren't your friends aren't in the list", !(await kit.evaluate(`!!document.querySelector('li[data-friend="${sam.id}"]')`)));
  {
    const html = await kit.evaluate("document.documentElement.outerHTML");
    check("The page never contains Robin's song", !html.includes(robinsSong.track_name) && !html.includes(robinsSong.spotify_track_id));
  }
  await kit.evaluate(`document.querySelector('li[data-friend]').closest("section").scrollIntoView({ block: "center" })`);
  await sleep(400);
  await kit.shot("2-people");
  const caseysSong = await spotifyPick("Mr Brightside The Killers");
  await casey.client.from("picks").insert({ reveal_at: upcoming, ...caseysSong });
  await pullDown();
  check("Casey picks, you pull down: Casey has the ring now", await waitUntil(() => friendRinged(casey)));

  console.log("\nHome");
  await kit.goto("/");
  await kit.waitFor(`!!document.querySelector("[data-friends-locked-in]")`, 30000);
  {
    const line = await friendsLine();
    check("Both friends have picked: \"All 2 of your friends have locked in their song of the week!\"", line?.text === "All 2 of your friends have locked in their song of the week!", line?.text);
    check("...with the number in the rings' green", line?.green === "rgb(74, 222, 128)", line?.green);
    check("...and it opens People", line?.href === "/people", line?.href);
  }
  check("Home has no lines for groups any more", !(await kit.evaluate(`!!document.querySelector("[data-home-lock-ins]")`)));
  {
    const html = await kit.evaluate("document.documentElement.outerHTML");
    check(
      "Home never shows other people's songs (Robin's, Casey's or Alex's)",
      [robinsSong, caseysSong, alexsSong].every((song) => !html.includes(song.track_name) && !html.includes(song.spotify_track_id)),
    );
  }
  await kit.shot("3-home");

  await casey.client.from("picks").delete().eq("user_id", casey.id);
  await pullDown();
  check(
    "Casey takes theirs back, you pull down: \"1 of your friends has locked in…\"",
    await waitUntil(async () => (await friendsLine())?.text === "1 of your friends has locked in their song of the week!"),
    (await friendsLine())?.text,
  );

  await kit.admin.from("picks").delete().eq("user_id", robin.id).eq("reveal_at", upcoming);
  await pullDown();
  check(
    "No friends have picked, but you have: \"You’re first on air!…\"",
    await waitUntil(async () => (await friendsLine())?.text === "You’re first on air! None of your friends have locked in yet."),
    (await friendsLine())?.text,
  );

  await kit.admin.from("picks").delete().eq("user_id", kit.userId).eq("reveal_at", upcoming);
  await kit.goto("/");
  await kit.waitFor(`!!document.querySelector("[data-friends-locked-in]")`, 30000);
  {
    const line = await friendsLine();
    check("Nobody has picked: \"The airwaves are quiet… be the first of your friends to lock in!\"", line?.text === "The airwaves are quiet… be the first of your friends to lock in!", line?.text);
    check("...and it opens the song picker", line?.href === "/pick", line?.href);
  }
  await kit.shot("4-home-nobody");

  // Down to one friend (Casey unfriends you), who has picked: "1 of your
  // friends has…", not "All 1".
  await casey.client.rpc("remove_friend", { p_friend_id: kit.userId });
  await kit.admin.from("picks").insert({ user_id: robin.id, reveal_at: upcoming, ...robinsSong });
  await kit.goto("/");
  await kit.waitFor(`!!document.querySelector("[data-friends-locked-in]")`, 30000);
  check(
    "One friend out of one: \"1 of your friends has locked in…\" (not \"All 1\")",
    (await friendsLine())?.text === "1 of your friends has locked in their song of the week!",
    (await friendsLine())?.text,
  );

  // No friends at all (only group-mates): no line.
  await robin.client.rpc("remove_friend", { p_friend_id: kit.userId });
  await kit.goto("/");
  await kit.waitFor(`document.body.innerText.includes("Next reveal")`, 30000);
  await sleep(1500);
  check("With no friends (only group-mates), Home has no friends line", (await friendsLine()) === null, JSON.stringify(await friendsLine()));

  const problems = kit.takeProblems().filter((problem) => !problem.includes("404"));
  check("No errors on the pages", problems.length === 0, problems.join(" | "));
});

console.log(failures === 0 ? "\nAll lock-in checks passed." : `\n${failures} lock-in check(s) failed.`);
process.exitCode = failures === 0 ? 0 : 1;
