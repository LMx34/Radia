// Checks the "Add your first friends" card for new people: it shows on the
// Feed and Home for someone with no connections apart from the owner
// account, with their QR code, code and "Share link", the name search, and
// "Join a group with a code". It goes away by itself once they join a group
// or have another friend, comes back if they're on their own again, and can
// be hidden (✕), which lasts.
// The test database has no owner, so this borrows the owner setting for a
// moment (a temporary account) and puts it back afterwards.
// Run against the local dev server (TEST database).
// Usage: node first-friends-flow.mjs <project dir> <out dir>
import { sleep, withEdge } from "./edge-kit.mjs";

const [projectDir, outDir] = process.argv.slice(2);

let failures = 0;
function check(label, passed, detail = "") {
  if (!passed) failures += 1;
  console.log(`${passed ? "PASS" : "FAIL"}  ${label}${detail ? ` (${detail})` : ""}`);
}

await withEdge({ projectDir, outDir, displayName: "New Person" }, async (kit) => {
  if (process.env.RADIA_BASE_URL) throw new Error("Run this against the local dev server (test database) only.");

  // The owner (a temporary account), already your friend, as on the live site.
  const { data: settings, error: settingsError } = await kit.admin.from("app_settings").select("owner_id").single();
  if (settingsError) throw new Error(`Couldn't read the settings: ${settingsError.message}`);
  const owner = await kit.createExtraPerson("Owner Test");
  await kit.admin.from("app_settings").update({ owner_id: owner.id }).eq("id", true);
  try {
    const card = `document.querySelector("[data-first-friends]")`;
    const shown = () => kit.evaluate(`!!${card}`);
    const { data: myCode } = await kit.admin.from("personal_codes").select("code").eq("user_id", kit.userId).single();

    console.log("Someone new (friends only with the owner)");
    await kit.goto("/feed");
    await kit.waitFor(`!!${card}`, 30000).catch(() => {});
    check("The Feed shows “Add your first friends”", await kit.evaluate(`${card}?.innerText.includes("Add your first friends") ?? false`));
    check("...with their QR code", await kit.evaluate(`!!${card}.querySelector('[aria-label^="QR code for"]')`));
    check("...and their code", (await kit.evaluate(`${card}.querySelector("[data-code]")?.dataset.code`)) === myCode.code);
    check("...and “Share link”", await kit.evaluate(`[...${card}.querySelectorAll("button")].some((b) => b.innerText.includes("Share link"))`));
    check("...and the name search", await kit.evaluate(`!!${card}.querySelector("input#people-search")`));
    check("...and “Join a group with a code”", await kit.evaluate(`${card}.innerText.includes("Join a group with a code")`));
    await kit.shot("1-feed-first-friends");
    await kit.goto("/");
    await kit.waitFor(`!!${card}`, 30000).catch(() => {});
    check("Home shows it too", await shown());
    await kit.evaluate(`${card}.scrollIntoView({ block: "center" })`);
    await sleep(500);
    await kit.shot("2-home-first-friends");

    console.log("\nSearching by name from the card");
    const sam = await kit.createExtraPerson("Samwise Firstfriend", { friend: false });
    await kit.goto("/feed");
    await kit.waitFor(`!!${card}`, 30000);
    await kit.click("[data-first-friends] input#people-search");
    await kit.type("Samwise Firstf");
    check(
      "The search finds people, with “Add friend”",
      await kit.waitFor(`${card}.innerText.includes("Samwise Firstfriend") && ${card}.innerText.includes("Add friend")`, 15000).catch(() => false),
    );

    console.log("\nJoining a group from the card");
    const { data: groupId, error: groupError } = await sam.client.rpc("create_group", { p_name: "First friends test" });
    if (groupError) throw new Error(`Couldn't create a group: ${groupError.message}`);
    const { data: group } = await kit.admin.from("groups").select("invite_code").eq("id", groupId).single();
    await kit.goto("/feed");
    await kit.waitFor(`!!${card}`, 30000);
    await kit.clickText("[data-first-friends] button", "Join a group with a code");
    await kit.waitFor(`!!document.querySelector("[data-first-friends] input[name=code]")`, 10000);
    await kit.click("[data-first-friends] input[name=code]");
    await kit.type(group.invite_code);
    await kit.clickText("[data-first-friends] button", "Join group");
    check("Joining takes you to the group", await kit.waitFor(`location.pathname === "/groups/${groupId}"`, 20000).catch(() => false));
    await kit.goto("/feed");
    await sleep(1500);
    check("Once you're in a group, the card is gone from the Feed", !(await shown()));
    await kit.goto("/");
    await sleep(1500);
    check("...and from Home", !(await shown()));

    console.log("\nOn your own again, then a friend");
    await kit.admin.from("group_members").delete().eq("group_id", groupId).eq("user_id", kit.userId);
    await kit.goto("/feed");
    await kit.waitFor(`!!${card}`, 30000).catch(() => {});
    check("Leaving the group brings it back", await shown());
    await kit.admin.from("friendships").insert([
      { user_id: kit.userId, friend_id: sam.id },
      { user_id: sam.id, friend_id: kit.userId },
    ]);
    await kit.goto("/feed");
    await sleep(1500);
    check("A friend (other than the owner) makes it go away", !(await shown()));
    await kit.admin.from("friendships").delete().or(`and(user_id.eq.${kit.userId},friend_id.eq.${sam.id}),and(user_id.eq.${sam.id},friend_id.eq.${kit.userId})`);

    console.log("\nHiding it");
    await kit.goto("/feed");
    await kit.waitFor(`!!${card}`, 30000).catch(() => {});
    check("With no friends again, it's back", await shown());
    await kit.click("[data-first-friends-hide]");
    await sleep(500);
    check("✕ hides it straight away", !(await shown()));
    await kit.goto("/feed");
    await sleep(1500);
    check("...and it stays hidden on the Feed", !(await shown()));
    await kit.goto("/");
    await sleep(1500);
    check("...and on Home", !(await shown()));

    const problems = kit.takeProblems();
    check("No errors on the pages", problems.length === 0, problems.join(" | "));
  } finally {
    // Put the owner setting back as it was.
    await kit.admin.from("app_settings").update({ owner_id: settings.owner_id }).eq("id", true);
  }
});

console.log(failures === 0 ? "\nAll first-friends checks passed." : `\n${failures} first-friends check(s) failed.`);
process.exitCode = failures === 0 ? 0 : 1;
