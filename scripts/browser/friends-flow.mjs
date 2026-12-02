// Walks through friends and groups in the browser: your code and QR code,
// adding a friend, creating and joining groups, invite links (logged in and
// logged out), the Feed's group tags, unfriending and leaving.
// Run against the local dev server (TEST database) only.
// Usage: node friends-flow.mjs <project dir> <out dir>
import { randomBytes } from "node:crypto";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { BASE, sleep, spotifyPick, withEdge } from "./edge-kit.mjs";

const [projectDir, outDir] = process.argv.slice(2);
const { weeklyTimesAround } = await import(pathToFileURL(join(projectDir, "src/features/reveal/weekly-time.ts")).href);
const { REVEAL_SCHEDULE } = await import(pathToFileURL(join(projectDir, "src/config.ts")).href);
const { encode } = await import(pathToFileURL(join(projectDir, "node_modules/uqr/dist/index.mjs")).href);

let failures = 0;
function check(label, passed, detail = "") {
  if (!passed) failures += 1;
  console.log(`${passed ? "PASS" : "FAIL"}  ${label}${detail ? ` (${detail})` : ""}`);
}

const format = (code) => `${code.slice(0, 4)}-${code.slice(4)}`;

// The squares a correct QR code for this link would have (same drawing as the app).
function qrPath(value) {
  const { size, data } = encode(value, { ecc: "M", border: 2 });
  let path = "";
  data.forEach((row, y) => {
    for (let x = 0; x < size; ) {
      if (!row[x]) {
        x += 1;
        continue;
      }
      let run = 1;
      while (x + run < size && row[x + run]) run += 1;
      path += `M${x} ${y}h${run}v1h-${run}z`;
      x += run;
    }
  });
  return path;
}

const extraAccounts = [];

await withEdge({ projectDir, outDir }, async (kit) => {
  if (process.env.RADIA_BASE_URL) throw new Error("Run this against the local dev server (test database) only.");
  const main = () => kit.evaluate(`document.querySelector("main")?.innerText ?? ""`);
  const path = () => kit.evaluate("location.pathname");
  const codeOf = async (userId) =>
    (await kit.admin.from("personal_codes").select("code").eq("user_id", userId).single()).data.code;
  const groupCodeOf = async (groupId) =>
    (await kit.admin.from("groups").select("invite_code").eq("id", groupId).single()).data.invite_code;
  const shownCode = () => kit.evaluate(`[...document.querySelectorAll("[data-code]")].find((e) => e.checkVisibility())?.dataset.code`);
  const shownQr = () =>
    kit.evaluate(`[...document.querySelectorAll('svg[role=img][aria-label^="QR code"] path')].find((e) => e.checkVisibility())?.getAttribute("d")`);

  // Clicks the visible element matching the selector whose text includes
  // `text`, once React has made it interactive (the dev server can be slow).
  async function clickText(selector, text) {
    const find = `[...document.querySelectorAll(${JSON.stringify(selector)})].find(
      (candidate) => candidate.checkVisibility() && candidate.textContent.trim().includes(${JSON.stringify(text)}),
    )`;
    await kit
      .waitFor(`(() => { const e = ${find}; return Boolean(e) && Object.keys(e).some((key) => key.startsWith("__reactProps")); })()`, 30000)
      .catch(() => {});
    const box = await kit.evaluate(`(() => {
      const element = ${find};
      if (!element) return null;
      element.scrollIntoView({ block: "center" });
      const r = element.getBoundingClientRect();
      const x = r.x + r.width / 2;
      const y = r.y + r.height / 2;
      const hit = document.elementFromPoint(x, y);
      return { x, y, onTarget: Boolean(hit && (hit === element || element.contains(hit))), hit: hit?.outerHTML.slice(0, 100) };
    })()`);
    if (!box) throw new Error(`Nothing to click: ${selector} "${text}"`);
    if (!box.onTarget) console.log(`(note: tapping "${text}" lands on ${box.hit})`);
    for (const type of ["mousePressed", "mouseReleased"]) {
      await kit.send("Input.dispatchMouseEvent", { type, x: box.x, y: box.y, button: "left", clickCount: 1 });
    }
  }
  async function fill(selector, text) {
    await kit.click(selector);
    await kit.type(text);
  }

  const myCode = await codeOf(kit.userId);

  // 1. People: your code and QR code, and nobody yet.
  await kit.goto("/people", 6000);
  check("People shows your personal code, in a compact row", (await shownCode()) === myCode && (await main()).includes(format(myCode)));
  await kit.click("[data-code-button]");
  await kit.waitFor(`!!document.querySelector("dialog[open] svg[role=img]")`, 10000).catch(() => {});
  await sleep(500);
  check("Tapping it opens your QR code in a sheet, which opens your /add/ link on this site", (await shownQr()) === qrPath(`${BASE}/add/${myCode}`));
  await kit.shot("people-code-sheet");
  await kit.click("dialog[open] [data-sheet-close]");
  await kit.waitFor(`!document.querySelector("dialog[data-sheet]")`, 5000).catch(() => {});
  check("With nobody yet, it says how to start", (await main()).includes("No groups yet") && (await main()).includes("No friends yet"));
  await kit.shot("people-empty");

  // 2. Add a friend with their code, typed in lower case with a dash.
  const robin = await kit.createExtraPerson("Robin Test", { friend: false });
  await clickText("button", "Add a friend");
  await kit.waitFor(`Boolean(document.querySelector('#people-panel input[name=code]'))`, 5000).catch(async () => {
    console.log("(panel didn't open)", await kit.evaluate(`JSON.stringify({ expanded: [...document.querySelectorAll("button[aria-controls]")].map((b) => b.getAttribute("aria-expanded")), panel: document.querySelector("#people-panel")?.innerHTML.slice(0, 150), url: location.href })`));
    await kit.shot("people-panel-problem");
    console.log(kit.takeProblems());
    throw new Error("The Add a friend panel didn't open.");
  });
  await fill("#people-panel input[name=code]", "zzzz-zzzz");
  await clickText("#people-panel button[type=submit]", "Add friend");
  await kit.waitFor(`document.querySelector("main").innerText.includes("doesn’t match anyone")`, 10000).catch(() => {});
  check("A wrong code gets a clear message", (await main()).includes("That code doesn’t match anyone"));
  await kit.evaluate(`document.querySelector('#people-panel input[name=code]').select()`);
  await kit.type(format(await codeOf(robin.id)).toLowerCase());
  await clickText("#people-panel button[type=submit]", "Add friend");
  await kit.waitFor(`location.pathname === "/people/${robin.id}"`, 15000).catch(() => {});
  check("Adding a friend's code opens their profile", (await path()) === `/people/${robin.id}`);
  await kit.waitFor(`!!document.querySelector("main [data-confirm-trigger]")`, 10000).catch(() => {});
  check(
    "Their profile says you're friends, with a “✓ Friends” button (not a big Remove friend)",
    (await kit.evaluate(`document.querySelector("main [data-confirm-trigger]")?.innerText.trim()`)) === "Friends" && !(await main()).includes("Remove friend"),
  );

  // 3. Create a group.
  await kit.goto("/people", 4000);
  await clickText("button", "Create a group");
  await kit.waitFor(`Boolean(document.querySelector('#people-panel input[name=name]'))`, 5000);
  await fill("#people-panel input[name=name]", "Uni Crew");
  await clickText("#people-panel button[type=submit]", "Create group");
  await kit.waitFor(`location.pathname.startsWith("/groups/")`, 15000).catch(() => {});
  const groupId = (await path()).split("/")[2] ?? "";
  check("Creating a group opens its page", /^[0-9a-f-]{36}$/.test(groupId), await path());
  await kit.waitFor(`document.querySelector("main").innerText.includes("Invite people")`, 10000).catch(() => {});
  const groupText = await main();
  const groupCode = await groupCodeOf(groupId);
  check(
    "The group page shows its name, that you created it, and “Invite people” with its code",
    groupText.includes("Uni Crew") && groupText.includes("You created this group") && groupText.includes("Invite people") && groupText.includes(format(groupCode)),
  );
  await kit.click("[data-code-button]");
  await kit.waitFor(`!!document.querySelector("dialog[open] svg[role=img]")`, 10000).catch(() => {});
  await sleep(500);
  check("“Invite people” opens the group's QR code, which opens its /join/ link", (await shownQr()) === qrPath(`${BASE}/join/${groupCode}`));

  // 4. Someone joins with the code; the creator sees Remove next to them.
  const sam = await kit.createExtraPerson("Sam Test", { friend: false });
  await sam.client.rpc("join_group", { p_code: groupCode });
  await kit.goto(`/groups/${groupId}`, 4000);
  check("New members appear on the group page", (await main()).includes("Sam Test") && (await main()).includes("2 members"));
  check(
    "The creator sees Remove next to other members",
    await kit.evaluate(`[...document.querySelectorAll("main button")].some((b) => b.checkVisibility() && b.textContent.trim() === "Remove")`),
  );
  await kit.shot("group-page");

  // 5. New code (in the invite sheet): asks first, and the old code stops working.
  await kit.click("[data-code-button]");
  await kit.waitFor(`!!document.querySelector("dialog[open] svg[role=img]")`, 10000).catch(() => {});
  await sleep(500);
  await clickText("dialog[open] button", "New code");
  await kit.confirmSheet();
  await kit.waitFor(`(() => { const e = [...document.querySelectorAll("[data-code]")].find((x) => x.checkVisibility()); return e && e.dataset.code !== ${JSON.stringify(groupCode)}; })()`, 10000).catch(() => {});
  const replacement = await shownCode();
  check(
    "New code asks first, then replaces the group's code",
    kit.confirms.some(({ title }) => title === "Make a new code?") && Boolean(replacement) && replacement !== groupCode,
    replacement,
  );
  const { data: oldTry } = await robin.client.rpc("join_group", { p_code: groupCode });
  check("...and the old code stops working", oldTry?.[0]?.status === "not_found");

  // 6. The Feed: one post each, tagged with the groups you share.
  const { previous } = weeklyTimesAround(Date.now(), REVEAL_SCHEDULE);
  for (const [person, query] of [[sam, "Mr Brightside The Killers"], [robin, "Dancing Queen ABBA"]]) {
    const { error } = await kit.admin
      .from("picks")
      .insert({ ...(await spotifyPick(query)), user_id: person.id, reveal_at: new Date(previous).toISOString() });
    if (error) throw new Error(`Couldn't add a revealed pick: ${error.message}`);
  }
  await kit.goto("/feed", 6000);
  const tagsOn = (name) =>
    kit.evaluate(`[...document.querySelectorAll('article[aria-label="${name}’s pick"] [data-group-tag]')].map((t) => t.dataset.groupTag)`);
  check("Sam's post is tagged with the group you share", JSON.stringify(await tagsOn("Sam Test")) === JSON.stringify(["Uni Crew"]));
  check("Robin's post (a friend, no shared group) has no tags", (await tagsOn("Robin Test")).length === 0);
  check(
    "Each person appears once",
    (await kit.evaluate(`document.querySelectorAll("main article").length`)) === 2,
  );
  await kit.shot("feed-tags");

  // 7. Invite links while logged in: a group's /join/ page.
  const { data: workId } = await sam.client.rpc("create_group", { p_name: "Work Test" });
  const workCode = await groupCodeOf(workId);
  await kit.goto(`/join/${workCode}`, 5000);
  check("A group's invite link asks if you'd like to join", (await main()).includes("Join Work Test?") && (await main()).includes("1 member"));
  await kit.shot("join-landing");
  await clickText("main button", "Join group");
  await kit.waitFor(`location.pathname === "/groups/${workId}"`, 15000).catch(() => {});
  check("One tap joins the group and opens it", (await path()) === `/groups/${workId}`);

  // 8. A person's /add/ page, your own code, and a dead code.
  const alex = await kit.createExtraPerson("Alex Test", { friend: false });
  const alexCode = await codeOf(alex.id);
  await kit.goto(`/add/${alexCode}`, 5000);
  check("A person's invite link asks if you'd like to add them", (await main()).includes("Add Alex Test as a friend?"));
  await kit.shot("add-landing");
  await clickText("main button", "Add friend");
  await kit.waitFor(`location.pathname === "/people/${alex.id}"`, 15000).catch(() => {});
  check("One tap adds them and opens their profile", (await path()) === `/people/${alex.id}`);
  await kit.goto(`/add/${myCode}`, 4000);
  check("Your own invite link says it's yours", (await main()).includes("That’s your own code"));
  await kit.goto("/add/ZZZZZZZZ", 4000);
  check("A dead invite link says it doesn't work", (await main()).includes("This code doesn’t work"));

  // 9. People lists them all.
  await kit.goto("/people", 6000);
  const peopleText = await main();
  check(
    "People lists your groups and friends",
    ["Uni Crew", "Work Test", "Robin Test", "Alex Test"].every((name) => peopleText.includes(name)),
  );
  await kit.shotFull("people-full");

  // 10. Unfriend Robin: asks first; afterwards their profile is hidden.
  await kit.goto(`/people/${robin.id}`, 4000);
  await clickText("main button", "Friends");
  await kit.confirmSheet();
  await kit.waitFor(`location.pathname === "/people"`, 15000).catch(() => {});
  check(
    "“✓ Friends” offers Remove friend, which asks first, then goes back to People",
    kit.confirms.some(({ title }) => title === "Remove Robin Test as a friend?") && (await path()) === "/people",
  );
  await kit.goto(`/people/${robin.id}`, 4000);
  check("After unfriending, their profile can't be seen", (await kit.evaluate("document.body.innerText")).includes("We couldn’t find that page"));

  // 11. Remove Sam from Uni Crew, then leave it as the last member.
  await kit.goto(`/groups/${groupId}`, 4000);
  await clickText("main button", "Remove");
  await kit.confirmSheet();
  await kit.waitFor(`!document.querySelector("main").innerText.includes("Sam Test")`, 10000).catch(() => {});
  check("The creator can remove someone", !(await main()).includes("Sam Test") && (await main()).includes("1 member"));
  await clickText("main button", "Leave group");
  await kit.confirmSheet("confirm-leave-group");
  await kit.waitFor(`location.pathname === "/people"`, 15000).catch(() => {});
  const { data: gone } = await kit.admin.from("groups").select("id").eq("id", groupId).maybeSingle();
  check(
    "Leaving as the last member asks first, then deletes the group",
    kit.confirms.some(({ title, message }) => title === "Leave Uni Crew?" && message.includes("You’re the last one in it")) &&
      (await path()) === "/people" &&
      gone === null,
  );

  const problems = kit.takeProblems();
  check("No browser errors or warnings while logged in", problems.length === 0, problems.join(" | "));

  // 12. Logged out: a group's invite link leads to sign-up, which keeps the
  // code out of sight and needs none typed in.
  await kit.send("Network.clearBrowserCookies");
  await kit.goto(`/join/${workCode.toLowerCase()}`, 6000);
  check("Logged out, a group's invite link opens sign-up", (await path()) === "/signup");
  check(
    "...carrying the link's code, with no code box to fill in",
    await kit.evaluate(`(() => {
      const inputs = [...document.querySelectorAll("input[name=code]")];
      return inputs.length === 1 && inputs[0].type === "hidden" && inputs[0].value === ${JSON.stringify(workCode)};
    })()`),
  );
  check("...saying which group it is", (await main()).includes("You’re joining Work Test"));
  await kit.shot("signup-invite");
  const newbieEmail = `radia-ui-test-signup-${randomBytes(3).toString("hex")}@example.com`;
  await fill("input[name=displayName]", "Newbie Test");
  await fill("input[name=email]", newbieEmail);
  await fill("input[name=password]", "a-long-test-password-1");
  await clickText("button[type=submit]", "Create account");
  await kit.waitFor(`location.pathname === "/"`, 25000).catch(() => {});
  check("Signing up from the link logs you in", (await path()) === "/");
  const { data: listed } = await kit.admin.auth.admin.listUsers({ page: 1, perPage: 1000 });
  const newbie = listed.users.find((user) => user.email === newbieEmail);
  if (newbie) extraAccounts.push(newbie.id);
  const { data: membership } = await kit.admin
    .from("group_members")
    .select("group_id")
    .eq("user_id", newbie?.id ?? "")
    .eq("group_id", workId);
  check("...and puts you in the group", membership?.length === 1);
  await kit.goto("/people", 5000);
  check("...which shows on your People page", (await main()).includes("Work Test"));

  // 13. Logged out with an account already: log in from the invite, then back to it.
  await kit.send("Network.clearBrowserCookies");
  const known = { email: `radia-ui-test-known-${randomBytes(3).toString("hex")}@example.com`, password: "another-test-password-2" };
  const { data: knownUser } = await kit.admin.auth.admin.createUser({
    ...known,
    email_confirm: true,
    user_metadata: { display_name: "Known Test" },
  });
  if (knownUser?.user) extraAccounts.push(knownUser.user.id);
  await kit.goto(`/add/${alexCode}`, 6000);
  check(
    "Logged out, a person's invite link opens sign-up, saying who invited you",
    (await path()) === "/signup" && (await main()).includes("Alex Test invited you"),
  );
  await clickText("a", "Log in");
  await kit.waitFor(`location.pathname === "/login"`, 10000).catch(() => {});
  check("Log in keeps the invite", (await kit.evaluate("location.search")).includes(`next=%2Fadd%2F${alexCode}`) || (await kit.evaluate("location.search")).includes(`next=/add/${alexCode}`));
  await fill("input[name=email]", known.email);
  await fill("input[name=password]", known.password);
  await clickText("button[type=submit]", "Log in");
  await kit.waitFor(`location.pathname === "/add/${alexCode}"`, 20000).catch(() => {});
  await kit.waitFor(`document.querySelector("main")?.innerText.includes("Add Alex Test")`, 10000).catch(() => {});
  check("After logging in, you're back on the invite", (await main()).includes("Add Alex Test as a friend?"));

  // 14. Signing up needs no code: just a name, email and password.
  await kit.send("Network.clearBrowserCookies");
  await kit.goto("/signup", 5000);
  check("Sign-up has no code box", !(await kit.evaluate(`Boolean(document.querySelector("input[name=code]"))`)));
  await kit.shot("signup-plain");
  const plainEmail = `radia-ui-test-plain-${randomBytes(3).toString("hex")}@example.com`;
  await fill("input[name=displayName]", "Plain Test");
  await fill("input[name=email]", plainEmail);
  await fill("input[name=password]", "a-long-test-password-3");
  await clickText("button[type=submit]", "Create account");
  await kit.waitFor(`location.pathname === "/"`, 25000).catch(() => {});
  check("Signing up without a code works, and logs you in", (await path()) === "/");
  const accountsWith = async (email) =>
    (await kit.admin.auth.admin.listUsers({ page: 1, perPage: 1000 })).data.users.filter((user) => user.email === email);
  const [plain] = await accountsWith(plainEmail);
  if (plain) extraAccounts.push(plain.id);
  const { data: settings } = await kit.admin.from("app_settings").select("owner_id, auto_friend_owner").single();
  const ownerOnly = settings?.auto_friend_owner && settings.owner_id ? [settings.owner_id] : [];
  const { data: plainFriends } = await kit.admin.from("friendships").select("friend_id").eq("user_id", plain?.id ?? "");
  const { data: plainGroups } = await kit.admin.from("group_members").select("group_id").eq("user_id", plain?.id ?? "");
  check(
    "...and connects you to nobody but the owner (while that switch is on)",
    JSON.stringify((plainFriends ?? []).map((row) => row.friend_id)) === JSON.stringify(ownerOnly) && plainGroups?.length === 0,
  );

  // 15. Still one account per email address, whatever the capitals.
  await kit.send("Network.clearBrowserCookies");
  await kit.goto("/signup", 5000);
  await fill("input[name=displayName]", "Plain Again");
  await fill("input[name=email]", plainEmail.toUpperCase());
  await fill("input[name=password]", "a-long-test-password-4");
  await clickText("button[type=submit]", "Create account");
  await kit.waitFor(`document.querySelector("main").innerText.includes("already an account")`, 15000).catch(() => {});
  check(
    "A second account with the same email is refused",
    (await main()).includes("There’s already an account with that email") && (await accountsWith(plainEmail)).length === 1,
  );

  // 16. An invite link that has stopped working still lets you sign up.
  await kit.goto("/signup?code=ZZZZ-ZZZZ", 5000);
  check(
    "An invite link that has stopped working says so, and sends no code",
    (await main()).includes("That invite link has stopped working") &&
      !(await kit.evaluate(`Boolean(document.querySelector("input[name=code]"))`)),
  );
  await kit.shot("signup-link-stopped");

  const loggedOutProblems = kit.takeProblems();
  check("No browser errors or warnings while logged out", loggedOutProblems.length === 0, loggedOutProblems.join(" | "));

  for (const id of extraAccounts) await kit.admin.auth.admin.deleteUser(id);
  await sleep(500);
});

console.log(failures === 0 ? "\nAll friends-and-groups checks passed." : `\n${failures} friends-and-groups check(s) failed.`);
process.exitCode = failures ? 1 : 0;
