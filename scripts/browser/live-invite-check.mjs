// After going live: the invite and sign-up path on the real site, end to end.
// A temporary person makes a group; a logged-out visitor opens its invite
// link, signs up (the link's code goes along unseen) and lands in the group.
// Then a plain sign-up with no code, and a second try with the same email,
// which is refused. Everything made here is deleted at the end.
// Usage: RADIA_BASE_URL=https://radia-omega.vercel.app node live-invite-check.mjs <project dir> <out dir>
import { randomBytes } from "node:crypto";
import { BASE, sleep, withEdge } from "./edge-kit.mjs";

const [projectDir, outDir] = process.argv.slice(2);
let failures = 0;
function check(label, passed, detail = "") {
  if (!passed) failures += 1;
  console.log(`${passed ? "PASS" : "FAIL"}  ${label}${detail ? ` (${detail})` : ""}`);
}
const format = (code) => `${code.slice(0, 4)}-${code.slice(4)}`;
const madeAccounts = [];

await withEdge({ projectDir, outDir }, async (kit) => {
  const main = () => kit.evaluate(`document.querySelector("main")?.innerText ?? ""`);
  const path = () => kit.evaluate("location.pathname");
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
      return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
    })()`);
    if (!box) throw new Error(`Nothing to click: ${selector} "${text}"`);
    for (const type of ["mousePressed", "mouseReleased"]) {
      await kit.send("Input.dispatchMouseEvent", { type, x: box.x, y: box.y, button: "left", clickCount: 1 });
    }
  }
  async function fill(selector, text) {
    await kit.click(selector);
    await kit.type(text);
  }

  // Logged in (the kit's temporary viewer): People shows a code whose QR
  // link points at this site.
  await kit.goto("/people", 6000);
  const myCode = (await kit.admin.from("personal_codes").select("code").eq("user_id", kit.userId).single()).data.code;
  check("People shows your personal code", (await main()).includes(format(myCode)));
  // Tapping "Your code" opens its QR code in the slide-up sheet.
  await kit.click("[data-code-button]");
  await kit.waitFor(`!!document.querySelector("dialog[open] svg[role=img]")`, 10000).catch(() => {});
  await sleep(500);
  const label = await kit.evaluate(`[...document.querySelectorAll('svg[role=img][aria-label^="QR code"]')].find((e) => e.checkVisibility())?.getAttribute("aria-label")`);
  check("...and tapping it opens its QR code", label === `QR code for ${format(myCode)}`, label);
  await kit.shot("live-people");

  // A temporary person makes a group.
  const host = await kit.createExtraPerson("Live Check Host", { friend: false });
  const { data: groupId } = await host.client.rpc("create_group", { p_name: "Live check" });
  const groupCode = (await kit.admin.from("groups").select("invite_code").eq("id", groupId).single()).data.invite_code;

  // Logged out: the group's link → sign-up, carrying the code unseen.
  await kit.send("Network.clearBrowserCookies");
  await kit.goto(`/join/${groupCode}`, 6000);
  check("Logged out, an invite link opens sign-up", (await path()) === "/signup");
  check(
    "...carrying the link's code, with no code box to fill in",
    await kit.evaluate(`(() => {
      const inputs = [...document.querySelectorAll("input[name=code]")];
      return inputs.length === 1 && inputs[0].type === "hidden" && inputs[0].value === ${JSON.stringify(groupCode)};
    })()`),
  );
  check("...and says which group", (await main()).includes("You’re joining Live check"));
  await kit.shot("live-signup");

  const email = `radia-ui-test-live-${randomBytes(3).toString("hex")}@example.com`;
  await fill("input[name=displayName]", "Live Newcomer");
  await fill("input[name=email]", email);
  await fill("input[name=password]", "a-long-live-test-password");
  await clickText("button[type=submit]", "Create account");
  await kit.waitFor(`location.pathname === "/"`, 30000).catch(() => {});
  check("Signing up works on the live site (and logs you in)", (await path()) === "/", await path());
  const { data: listed } = await kit.admin.auth.admin.listUsers({ page: 1, perPage: 1000 });
  const newcomer = listed.users.find((user) => user.email === email);
  if (newcomer) madeAccounts.push(newcomer.id);
  const { data: membership } = await kit.admin.from("group_members").select("group_id").eq("user_id", newcomer?.id ?? "").eq("group_id", groupId);
  check("...puts the newcomer in the group", membership?.length === 1);
  const { data: settings } = await kit.admin.from("app_settings").select("owner_id, auto_friend_owner").single();
  const { data: friends } = await kit.admin.from("friendships").select("friend_id").eq("user_id", newcomer?.id ?? "");
  check(
    "...and makes them the owner's friend, and nobody else's",
    settings.auto_friend_owner && friends?.length === 1 && friends[0].friend_id === settings.owner_id,
  );
  await kit.goto("/people", 6000);
  check("Their People page shows the group", (await main()).includes("Live check"));

  // Logged out again: a plain sign-up, with no code at all.
  await kit.send("Network.clearBrowserCookies");
  await kit.goto("/signup", 6000);
  check("Sign-up has no code box", !(await kit.evaluate(`Boolean(document.querySelector("input[name=code]"))`)));
  const plainEmail = `radia-ui-test-live-plain-${randomBytes(3).toString("hex")}@example.com`;
  await fill("input[name=displayName]", "Live Plain");
  await fill("input[name=email]", plainEmail);
  await fill("input[name=password]", "a-long-live-test-password-2");
  await clickText("button[type=submit]", "Create account");
  await kit.waitFor(`location.pathname === "/"`, 30000).catch(() => {});
  check("Signing up without a code works on the live site", (await path()) === "/", await path());
  const accountsWith = async (address) =>
    (await kit.admin.auth.admin.listUsers({ page: 1, perPage: 1000 })).data.users.filter((user) => user.email === address);
  const [plain] = await accountsWith(plainEmail);
  if (plain) madeAccounts.push(plain.id);
  const { data: plainFriends } = await kit.admin.from("friendships").select("friend_id").eq("user_id", plain?.id ?? "");
  const { data: plainGroups } = await kit.admin.from("group_members").select("group_id").eq("user_id", plain?.id ?? "");
  check(
    "...making them the owner's friend, nobody else's, and in no group",
    settings.auto_friend_owner &&
      plainFriends?.length === 1 &&
      plainFriends[0].friend_id === settings.owner_id &&
      plainGroups?.length === 0,
  );

  // Still one account per email address.
  await kit.send("Network.clearBrowserCookies");
  await kit.goto("/signup", 6000);
  await fill("input[name=displayName]", "Live Plain Again");
  await fill("input[name=email]", plainEmail);
  await fill("input[name=password]", "a-long-live-test-password-3");
  await clickText("button[type=submit]", "Create account");
  await kit.waitFor(`document.querySelector("main")?.innerText.includes("already an account")`, 20000).catch(() => {});
  check(
    "A second account with the same email is refused",
    (await main()).includes("There’s already an account with that email") && (await accountsWith(plainEmail)).length === 1,
  );

  const problems = kit.takeProblems();
  check("No browser errors or warnings", problems.length === 0, problems.join(" | "));
  console.log(`(site: ${BASE})`);
});

// The newcomer isn't one of the kit's own accounts, so delete it here.
if (madeAccounts.length) {
  const { createRequire } = await import("node:module");
  const { join } = await import("node:path");
  const { createClient } = createRequire(join(projectDir, "package.json"))("@supabase/supabase-js");
  const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SECRET_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  for (const id of madeAccounts) await admin.auth.admin.deleteUser(id);
  console.log(`${madeAccounts.length} signed-up test account(s) deleted.`);
}

console.log(failures === 0 ? "\nAll live invite checks passed." : `\n${failures} live invite check(s) failed.`);
process.exitCode = failures ? 1 : 0;
