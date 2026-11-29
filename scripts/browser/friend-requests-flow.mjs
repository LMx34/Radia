// Walks through finding friends by name and friend requests (Stage 5): the
// search box on People, "Add friend" and "Requested", requests arriving (the
// dot on the planet icon and the Friend requests list), Accept and Decline,
// and the button on a group-mate's profile.
// Safe on the live site too (with ALLOW_LIVE): it only uses temporary
// accounts with names unique to the run, which are deleted afterwards (and
// their group goes with them).
// Usage: node friend-requests-flow.mjs <project dir> <out dir>
import { randomBytes } from "node:crypto";
import { sleep, withEdge } from "./edge-kit.mjs";

const [projectDir, outDir] = process.argv.slice(2);

let failures = 0;
function check(label, passed, detail = "") {
  if (!passed) failures += 1;
  console.log(`${passed ? "PASS" : "FAIL"}  ${label}${detail ? ` (${detail})` : ""}`);
}

// Names unique to this run, so the searches find only these people.
const run = randomBytes(2).toString("hex");

await withEdge({ projectDir, outDir }, async (kit) => {
  if (process.env.RADIA_BASE_URL && !process.env.ALLOW_LIVE) throw new Error("Run this against the live site only through run.mjs --live.");
  const main = () => kit.evaluate(`document.querySelector("main")?.innerText ?? ""`);
  const rowText = (selector) => kit.evaluate(`document.querySelector(${JSON.stringify(selector)})?.innerText ?? ""`);
  const dot = () => kit.evaluate(`document.querySelector("[data-friend-requests]")?.dataset.friendRequests ?? null`);
  const peopleLinkText = () =>
    kit.evaluate(`[...document.querySelectorAll('nav[aria-label="Main"] a')].find((a) => a.getAttribute("href") === "/people")?.textContent ?? ""`);
  const requestsList = () => kit.evaluate(`Boolean(document.querySelector('section[aria-label="Friend requests"]'))`);
  const requestFrom = async (from, to) =>
    ((await kit.admin.from("friend_requests").select("from_id").eq("from_id", from).eq("to_id", to)).data ?? []).length === 1;
  const areFriends = async (one, other) =>
    ((await kit.admin.from("friendships").select("user_id").eq("user_id", one).eq("friend_id", other)).data ?? []).length === 1 &&
    ((await kit.admin.from("friendships").select("user_id").eq("user_id", other).eq("friend_id", one)).data ?? []).length === 1;

  async function search(text) {
    await kit
      .waitFor(`Object.keys(document.querySelector("#people-search") ?? {}).some((key) => key.startsWith("__reactProps"))`, 30000)
      .catch(() => {});
    await kit.click("#people-search");
    await kit.evaluate(`document.querySelector("#people-search").select()`);
    await kit.type(text);
  }

  const quinn = await kit.createExtraPerson(`Quinn Harbour ${run}`, { friend: false });
  const robin = await kit.createExtraPerson(`Robin Marsh ${run}`, { friend: false });
  const casey = await kit.createExtraPerson(`Casey Marsh ${run}`, { friend: false });
  const gale = await kit.createExtraPerson(`Gale Morrow ${run}`, { friend: false });

  // 1. People: the search box, and no requests yet.
  await kit.goto("/people", 6000);
  check(
    "People has a Find friends search, saying what happens",
    (await kit.evaluate(`Boolean(document.querySelector("#people-search"))`)) &&
      (await main()).includes("They’ll get a friend request. Once they accept, you’ll see each other’s songs."),
  );
  check("With no requests, there's no requests list and no dot", !(await requestsList()) && (await dot()) === null);

  // 2. Searching: keep typing, then a stranger's name.
  await search("q");
  await kit.waitFor(`document.querySelector("#people-search-status").innerText.includes("Keep typing")`, 5000).catch(() => {});
  check("One letter isn't enough", (await rowText("#people-search-status")).includes("Keep typing"));
  await kit.type(`uinn harbour ${run}`);
  await kit.waitFor(`Boolean(document.querySelector('[data-person="${quinn.id}"]'))`, 15000).catch(() => {});
  const quinnRow = `[data-person="${quinn.id}"]`;
  check(
    "Typing part of a name finds a stranger, with an Add friend button",
    (await rowText(quinnRow)).includes(`Quinn Harbour ${run}`) && (await rowText(quinnRow)).includes("Add friend"),
  );
  check(
    "A stranger's result isn't a link (their profile is private)",
    (await kit.evaluate(`document.querySelectorAll('${quinnRow} a').length`)) === 0,
  );
  await kit.shot("search-results");

  // 3. Add friend, then take it back, then ask again.
  await kit.clickText(`${quinnRow} button`, "Add friend");
  await kit.waitFor(`document.querySelector('${quinnRow}').innerText.includes("Requested")`, 15000).catch(() => {});
  check(
    "Add friend sends a request and shows Requested",
    (await rowText(quinnRow)).includes("Requested") && (await requestFrom(kit.userId, quinn.id)),
  );
  await kit.shot("search-requested");
  await kit.clickText(`${quinnRow} button`, "Requested");
  await kit.confirmSheet();
  await kit.waitFor(`document.querySelector('${quinnRow}').innerText.includes("Add friend")`, 15000).catch(() => {});
  check(
    "Tapping Requested asks first, then takes the request back",
    kit.confirms.some(({ title }) => title === `Cancel your friend request to Quinn Harbour ${run}?`) &&
      (await rowText(quinnRow)).includes("Add friend") &&
      !(await requestFrom(kit.userId, quinn.id)),
  );
  await kit.clickText(`${quinnRow} button`, "Add friend");
  await kit.waitFor(`document.querySelector('${quinnRow}').innerText.includes("Requested")`, 15000).catch(() => {});

  // 4. Quinn accepts (on their phone); Quinn is now in your friends.
  const { data: accepted } = await quinn.client.rpc("accept_friend_request", { p_person_id: kit.userId });
  await kit.goto("/people", 5000);
  check(
    "Once they accept, they're in Your friends",
    accepted === "friend" && (await areFriends(kit.userId, quinn.id)) &&
      (await kit.evaluate(`Boolean(document.querySelector('main a[href="/people/${quinn.id}"]'))`)),
  );

  // 5. No match.
  await search(`zzqx${run}`);
  await kit.waitFor(`document.querySelector("#people-search-status").innerText.includes("No one on Radia matches")`, 15000).catch(() => {});
  check("A name nobody has says so", (await rowText("#people-search-status")).includes(`No one on Radia matches “zzqx${run}”.`));

  // 6. Two requests arrive: the dot, and the Friend requests list.
  await robin.client.rpc("send_friend_request", { p_person_id: kit.userId });
  await casey.client.rpc("send_friend_request", { p_person_id: kit.userId });
  await kit.goto("/people", 6000);
  check("A dot on the planet icon shows requests are waiting", (await dot()) === "2");
  check("...and screen readers hear how many", (await peopleLinkText()).includes("People, 2 friend requests"));
  const robinRequest = `[data-request-from="${robin.id}"]`;
  const caseyRequest = `[data-request-from="${casey.id}"]`;
  check(
    "Friend requests are listed at the top, with Accept and Decline",
    (await main()).toLowerCase().includes("friend requests (2)") &&
      (await rowText(robinRequest)).includes(`Robin Marsh ${run}`) &&
      (await rowText(robinRequest)).includes("Wants to be friends") &&
      (await rowText(robinRequest)).includes("Accept") &&
      (await rowText(robinRequest)).includes("Decline") &&
      (await rowText(caseyRequest)).includes(`Casey Marsh ${run}`),
  );
  await kit.shot("requests");

  // On a phone, tapping the search box (low on the page, under the requests)
  // brings it to the top of what's visible, so its results aren't hidden
  // behind the keyboard. (Here: a touch screen whose visible part shrinks
  // to 450px, as when the keyboard comes up.)
  await kit.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
  await kit.evaluate("window.scrollTo(0, 0)");
  await kit.evaluate(`document.querySelector("#people-search").focus()`);
  await kit.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 450, deviceScaleFactor: 2, mobile: true });
  await sleep(1500);
  const searchTop = await kit.evaluate(`Math.round(document.querySelector("#people-search").getBoundingClientRect().top - visualViewport.offsetTop)`);
  check("On a phone, the search box moves to the top while you type, leaving room for results", searchTop >= 0 && searchTop <= 40, `${searchTop}px from the top`);
  await kit.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await kit.send("Emulation.setTouchEmulationEnabled", { enabled: false });
  await kit.evaluate("document.activeElement?.blur()");

  await kit.goto("/", 4000);
  check("The dot shows on other pages too", (await dot()) === "2");
  await kit.shot("home-dot");

  // 7. Accept Robin, decline Casey.
  await kit.goto("/people", 5000);
  await kit.clickText(`${robinRequest} button`, "Accept");
  await kit.waitFor(`!document.querySelector('${robinRequest}')`, 15000).catch(() => {});
  await kit.waitFor(`document.querySelector("[data-friend-requests]")?.dataset.friendRequests === "1"`, 10000).catch(() => {});
  check(
    "Accept makes you friends and moves them into Your friends",
    (await areFriends(kit.userId, robin.id)) &&
      (await kit.evaluate(`Boolean(document.querySelector('main a[href="/people/${robin.id}"]'))`)),
  );
  check("...and the dot counts one fewer", (await dot()) === "1");
  await kit.clickText(`${caseyRequest} button`, "Decline");
  await kit.waitFor(`!document.querySelector('${caseyRequest}')`, 15000).catch(() => {});
  await kit.waitFor(`!document.querySelector("[data-friend-requests]")`, 10000).catch(() => {});
  check(
    "Decline removes the request, without making you friends",
    !(await requestFrom(casey.id, kit.userId)) && !(await areFriends(kit.userId, casey.id)) &&
      !(await requestsList()),
  );
  check("...and with none left, the dot goes", (await dot()) === null);

  // 8. A group-mate's profile has Add friend.
  const { data: groupId } = await gale.client.rpc("create_group", { p_name: `Flow ${run}` });
  const { error: memberError } = await kit.admin.from("group_members").insert({ group_id: groupId, user_id: kit.userId });
  if (memberError) throw new Error(`Couldn't put the viewer in the group: ${memberError.message}`);
  await kit.goto(`/people/${gale.id}`, 5000);
  check(
    "A group-mate's profile has Add friend (and no Remove friend)",
    (await main()).includes("Add friend") && !(await main()).includes("Remove friend"),
  );
  await kit.shot("profile-add");
  await kit.clickText("main button", "Add friend");
  await kit.waitFor(`document.querySelector("main").innerText.includes("Requested")`, 15000).catch(() => {});
  check("Tapping it sends a request", (await main()).includes("Requested") && (await requestFrom(kit.userId, gale.id)));
  await kit.clickText("main button", "Requested");
  await kit.confirmSheet();
  await kit.waitFor(`document.querySelector("main").innerText.includes("Add friend")`, 15000).catch(() => {});
  check("...which can be taken back", (await main()).includes("Add friend") && !(await requestFrom(kit.userId, gale.id)));

  // 9. When the group-mate asks you, their profile says so.
  await gale.client.rpc("send_friend_request", { p_person_id: kit.userId });
  await kit.goto(`/people/${gale.id}`, 5000);
  check(
    "Their profile shows their request, with Accept and Decline",
    (await main()).includes(`Gale Morrow ${run} wants to be friends.`) &&
      (await main()).includes("Accept") && (await main()).includes("Decline"),
  );
  await kit.shot("profile-received");
  await kit.clickText("main button", "Accept");
  await kit.waitFor(`!!document.querySelector("main [data-confirm-trigger]")`, 15000).catch(() => {});
  check(
    "Accepting there makes you friends (the profile shows “✓ Friends”)",
    (await areFriends(kit.userId, gale.id)) && (await kit.evaluate(`document.querySelector("main [data-confirm-trigger]")?.innerText.trim()`)) === "Friends",
  );

  // 10. Search shows friends as friends, and their names open their profiles.
  await kit.goto("/people", 5000);
  await search(`gale morrow ${run}`);
  const galeRow = `[data-person="${gale.id}"]`;
  await kit.waitFor(`Boolean(document.querySelector('${galeRow}'))`, 15000).catch(() => {});
  check(
    "Search shows a friend as Friends, linked to their profile",
    (await rowText(galeRow)).includes("Friends") &&
      (await kit.evaluate(`Boolean(document.querySelector('${galeRow} a[href="/people/${gale.id}"]'))`)),
  );

  const problems = kit.takeProblems();
  check("No browser errors or warnings", problems.length === 0, problems.join(" | "));
  await sleep(500);
});

console.log(failures === 0 ? "\nAll friend-request checks passed." : `\n${failures} friend-request check(s) failed.`);
process.exitCode = failures ? 1 : 0;
