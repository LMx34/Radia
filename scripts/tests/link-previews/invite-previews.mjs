// Checks invite links' preview cards the way iMessage, WhatsApp and the like
// see them: logged-out requests to /add/CODE and /join/CODE as link-preview
// services and as people's browsers. Covers the card's words and picture,
// the sign-up redirect people still get, odd names, unknown and replaced
// codes, that a card gives away nothing but the name, renames, and the main
// site's plain card. (From the code-reviewer's checks of the invite link
// previews, December 2026.)
//
// It makes temporary test accounts, groups and a pick on the TEST project,
// named like test:db's so the next test:db removes any an interrupted run
// leaves behind, and deletes them afterwards. It prints names, never codes.
//
// Run it against the local dev server, or a branch's Vercel preview (which
// also checks that Vercel keeps the pictures). Never the live site.
//   npm run test:link-previews                      (with npm run dev running)
//   npm run test:link-previews -- https://radia-git-<branch>-radia6.vercel.app
// Add --pictures=<folder> to save the pictures, to look at them.

import { randomBytes } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createServerClient } from "@supabase/ssr";
import { createClient } from "@supabase/supabase-js";
import { testSettings } from "../../lib/env-files.mjs";

const LIVE_SITE = "radia-omega.vercel.app";
const args = process.argv.slice(2);
const BASE = (args.find((arg) => !arg.startsWith("--")) ?? "http://localhost:3000").replace(/\/$/, "");
const picturesFolder = args.find((arg) => arg.startsWith("--pictures="))?.slice("--pictures=".length);
const site = new URL(BASE);
if (!/^https?:$/.test(site.protocol) || site.hostname === LIVE_SITE) {
  console.error(`Give the local dev server or a branch's preview, never the live site (${BASE}).`);
  process.exit(1);
}
const ON_VERCEL = site.protocol === "https:";
if (picturesFolder) mkdirSync(picturesFolder, { recursive: true });

const env = testSettings(); // stops if the test settings are missing or point at the live project
const noSession = { persistSession: false, autoRefreshToken: false };
const admin = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SECRET_KEY, { auth: noSession });

const DESCRIPTION = "Pick a song every week. See your friends’ picks on Sunday at 1pm.";
const GENERAL_TITLE = "You’ve been invited to Radia";
const GENERAL_CARD = "/invite-preview/card";
const runId = randomBytes(3).toString("hex");
const EMAIL_PREFIX = `radia-db-test-links-${runId}-`; // test:db removes leftovers starting "radia-db-test-"
const createdUserIds = [];
const createdGroupIds = [];
let failures = 0;

// Personal codes are only ever shown to their owner, so the output hides
// this run's codes, however they're written, and anything shaped like one.
const knownCodes = [];
function hideCodes(text) {
  let hidden = String(text);
  for (const code of knownCodes) {
    hidden = hidden.replace(new RegExp(`${code.slice(0, 4)}-?${code.slice(4)}`, "gi"), "CODE");
  }
  return hidden.replace(/\b[A-HJKMNP-Z2-9]{8}\b/g, "CODE");
}
function check(description, passed, detail) {
  console.log(`  ${passed ? "PASS" : "FAIL"}  ${hideCodes(description)}${!passed && detail ? ` (${hideCodes(detail)})` : ""}`);
  if (!passed) failures += 1;
}

const SERVICES = {
  iMessage:
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_11_1) AppleWebKit/601.2.4 (KHTML, like Gecko) Version/9.0.1 Safari/601.2.4 facebookexternalhit/1.1 Facebot Twitterbot/1.0",
  "WhatsApp (Android)": "WhatsApp/2.23.20.0 A",
  "WhatsApp (iPhone)": "WhatsApp/2.23.18.78 i",
  "Messenger and Instagram": "facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)",
  Telegram: "TelegramBot (like TwitterBot)",
  Slack: "Slackbot-LinkExpanding 1.0 (+https://api.slack.com/robots)",
  Discord: "Mozilla/5.0 (compatible; Discordbot/2.0; +https://discordapp.com)",
  Teams: "Mozilla/5.0 (Windows NT 6.1; WOW64) SkypeUriPreview Preview/0.5 skype-url-preview@microsoft.com",
  Snapchat: "Mozilla/5.0 (compatible; Snap URL Preview Service; bot; snapchat; https://developers.snap.com/robots)",
  Signal: "WhatsApp/2",
};

const PEOPLE = {
  "Safari on an iPhone":
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1",
  "Chrome on Android":
    "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36",
  "WhatsApp's built-in browser (Android)":
    "Mozilla/5.0 (Linux; Android 14; SM-S918B Build/UP1A.231005.007; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.6778.39 Mobile Safari/537.36 WhatsApp/2.24.25.78",
  "Instagram's built-in browser":
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 357.0.0.25.101 (iPhone15,2; iOS 18_0; en_GB; en-GB; scale=3.00; 1179x2556; 658587044)",
  "Facebook's built-in browser":
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 [FBAN/FBIOS;FBAV/490.0.0.0;FBBV/1;FBDV/iPhone15,2;FBMD/iPhone;FBSN/iOS;FBSV/18.0;FBSS/3;FBCR/;FBID/phone;FBLC/en_GB;FBOP/5]",
  "Messenger's built-in browser (Android)":
    "Mozilla/5.0 (Linux; Android 14; Pixel 8 Build/AP2A; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.0.0 Mobile Safari/537.36 [FB_IAB/Orca-Android;FBAV/480.0.0.0;]",
  "Snapchat's built-in browser":
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Snapchat/13.20.0.39 (like Safari/8618.1.15.10.15, panda)",
  "Discord's built-in browser":
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Discord/250.0",
};

function decode(text) {
  return text
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#x27;/g, "'")
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, "&");
}

function metas(html) {
  const head = html.split("</head>")[0];
  const read = (attr, key) => {
    const match = head.match(new RegExp(`<meta[^>]*${attr}="${key}"[^>]*content="([^"]*)"`, "i"));
    return match ? decode(match[1]) : null;
  };
  return {
    title: decode(head.match(/<title>([^<]*)<\/title>/)?.[1] ?? ""),
    ogTitle: read("property", "og:title"),
    ogDescription: read("property", "og:description"),
    ogImage: read("property", "og:image"),
    ogUrl: read("property", "og:url"),
    twitterCard: read("name", "twitter:card"),
    robots: read("name", "robots"),
  };
}

const pathOf = (url) => (url ? new URL(url).pathname : "none");

async function get(path, agent, { follow = false, method = "GET", headers = {} } = {}) {
  const response = await fetch(`${BASE}${path}`, {
    method,
    headers: { "user-agent": agent, ...headers },
    redirect: follow ? "follow" : "manual",
  });
  return { response, html: response.status === 200 && method !== "HEAD" ? await response.text() : "" };
}

function pngSize(buffer) {
  if (buffer.subarray(0, 8).toString("hex") !== "89504e470d0a1a0a") return null;
  return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
}

async function fetchPicture(url, agent = SERVICES.iMessage) {
  const response = await fetch(url, { headers: { "user-agent": agent }, redirect: "manual" });
  const buffer = Buffer.from(await response.arrayBuffer());
  return {
    status: response.status,
    type: response.headers.get("content-type"),
    location: response.headers.get("location"),
    vercelCache: response.headers.get("x-vercel-cache"),
    bytes: buffer.length,
    size: pngSize(buffer),
    buffer,
  };
}

function savePicture(name, picture) {
  if (picturesFolder && picture.status === 200) writeFileSync(join(picturesFolder, `${name}.png`), picture.buffer);
}

async function makePerson(label, name) {
  const email = `${EMAIL_PREFIX}${label}@example.com`;
  const password = randomBytes(24).toString("base64url");
  const { data, error } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { display_name: name },
  });
  if (error) throw new Error(`Couldn't make the test account "${label}": ${error.message}`);
  createdUserIds.push(data.user.id);
  await admin.from("profiles").update({ display_name: name }).eq("id", data.user.id);
  const { data: codeRow } = await admin.from("personal_codes").select("code").eq("user_id", data.user.id).single();
  knownCodes.push(codeRow.code);
  return { id: data.user.id, email, password, code: codeRow.code, name };
}

// A logged-in client for a test account, for what only its owner can do.
async function logIn(person) {
  const client = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, {
    auth: { ...noSession, storageKey: `${EMAIL_PREFIX}${person.id}` },
  });
  const { error } = await client.auth.signInWithPassword({ email: person.email, password: person.password });
  if (error) throw new Error(`Couldn't log in as a test account: ${error.message}`);
  return client;
}

// A test account's login cookies, made the way the app logs in, for asking
// for pages as that person.
async function sessionCookie(person) {
  const jar = new Map();
  const client = createServerClient(env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, {
    cookies: {
      getAll: () => [...jar].map(([name, value]) => ({ name, value })),
      setAll: (cookies) => cookies.forEach(({ name, value }) => (value ? jar.set(name, value) : jar.delete(name))),
    },
  });
  const { error } = await client.auth.signInWithPassword({ email: person.email, password: person.password });
  if (error) throw new Error(`Couldn't log in as a test account: ${error.message}`);
  return [...jar].map(([name, value]) => `${name}=${value}`).join("; ");
}

// The card a preview service gets for an invite link.
async function checkCard(label, path, expectedTitle, agent = SERVICES.iMessage) {
  const { response, html } = await get(path, agent);
  check(`${label}: the preview page, not a redirect`, response.status === 200, `got ${response.status} ${response.headers.get("location") ?? ""}`);
  if (response.status !== 200) return null;
  const card = metas(html);
  check(`${label}: the title is "${expectedTitle}"`, card.ogTitle === expectedTitle && card.title === expectedTitle, `got ${JSON.stringify(card.ogTitle)} / ${JSON.stringify(card.title)}`);
  check(`${label}: the description`, card.ogDescription === DESCRIPTION, `got ${JSON.stringify(card.ogDescription)}`);
  check(`${label}: a large picture card`, card.twitterCard === "summary_large_image", `got ${card.twitterCard}`);
  check(`${label}: the picture's address is on this site`, Boolean(card.ogImage?.startsWith(`${BASE}/`)), `got ${card.ogImage}`);
  check(`${label}: the link is the invite link`, Boolean(card.ogUrl?.endsWith(path.split("?")[0])), `got ${card.ogUrl}`);
  check(`${label}: kept out of search engines`, /noindex/.test(card.robots ?? ""), `got ${card.robots}`);
  check(`${label}: no photos`, !/\/api\/avatars|avatars\//.test(html));
  check(`${label}: no member counts`, !/\bmembers?\b|locked in/i.test(html));
  check(`${label}: nothing about songs`, !/spotify|track_name|album/i.test(html));
  return card;
}

// A card's picture: a 1200×630 PNG, small enough for WhatsApp.
async function checkPicture(label, url, name) {
  const picture = await fetchPicture(url);
  savePicture(name, picture);
  check(
    `${label}: the picture is a 1200×630 PNG`,
    picture.status === 200 && picture.type === "image/png" && picture.size?.width === 1200 && picture.size?.height === 630,
    `got ${picture.status} ${picture.type} ${JSON.stringify(picture.size)}`,
  );
  check(`${label}: under WhatsApp's limit of about 300 KB`, picture.bytes < 300 * 1024, `${picture.bytes} bytes`);
  return picture;
}

async function main() {
  console.log(`Invite link previews on ${BASE} (TEST database, run ${runId})\n`);
  const mary = await makePerson("mary", "Mary-Jane O’Brien");
  const tags = await makePerson("tags", `<b>Tom & "Jerry"</b>`);
  const emoji = await makePerson("emoji", "Zoë 🎧 李小龙");
  const sunnyEmoji = await makePerson("sunny-emoji", "Sunny 🎶 Day 🇬🇧"); // drawn as "Sunny Day"
  const sunny = await makePerson("sunny", "Sunny Day");
  const onlyEmoji = await makePerson("only-emoji", "🎶🎶");
  const long = await makePerson("long", "Bartholomewfitzgeraldsonvanxyz"); // 30 letters, one word
  const wide = await makePerson("wide", "WWWWWWWWWWWW"); // wide capitals, which must still fit
  const pairs = await makePerson("pairs", "Tom Wendy Yates"); // letter pairs the font tucks together

  // A group made by Mary herself (create_group needs a login).
  const client = await logIn(mary);
  const groupName = `DB test ${runId} Sun & <Club>`; // test:db removes leftover groups starting "DB test"
  const { data: groupId, error: groupError } = await client.rpc("create_group", { p_name: groupName });
  if (groupError) throw new Error(`Couldn't make the test group: ${groupError.message}`);
  createdGroupIds.push(groupId);
  const { data: groupRow } = await admin.from("groups").select("invite_code").eq("id", groupId).single();
  const groupCode = groupRow.invite_code;
  knownCodes.push(groupCode);
  const maryTitle = "Mary-Jane O’Brien invited you to Radia";

  console.log("A friend's link, as each preview service");
  for (const [service, agent] of Object.entries(SERVICES)) {
    await checkCard(`/add (${service})`, `/add/${mary.code}`, maryTitle, agent);
  }

  console.log("\nA friend's link, as people: still sent to sign-up");
  for (const [who, agent] of Object.entries(PEOPLE)) {
    const { response } = await get(`/add/${mary.code}`, agent);
    const location = response.headers.get("location") ?? "";
    check(`/add (${who}): sign-up, with the code`, response.status === 307 && location.endsWith(`/signup?code=${mary.code}`), `got ${response.status} ${location}`);
  }

  console.log("\nA group's link");
  const groupCard = await checkCard("/join (iMessage)", `/join/${groupCode}`, `Join ${groupName} on Radia`);
  await checkCard("/join (WhatsApp)", `/join/${groupCode}`, `Join ${groupName} on Radia`, SERVICES["WhatsApp (Android)"]);
  {
    const { response } = await get(`/join/${groupCode}`, PEOPLE["Safari on an iPhone"]);
    const location = response.headers.get("location") ?? "";
    check("/join (Safari on an iPhone): sign-up, with the code", response.status === 307 && location.endsWith(`/signup?code=${groupCode}`), `got ${response.status} ${location}`);
  }

  console.log("\nCodes typed differently, and odd names");
  await checkCard("/add in lower case", `/add/${mary.code.toLowerCase()}`, maryTitle);
  await checkCard("/add with a dash", `/add/${mary.code.slice(0, 4)}-${mary.code.slice(4)}`, maryTitle);
  await checkCard("/add with ?v=2 (a fresh link for testing)", `/add/${mary.code}?v=2`, maryTitle);
  const tagsCard = await checkCard("/add, a name with HTML in it", `/add/${tags.code}`, `<b>Tom & "Jerry"</b> invited you to Radia`);
  {
    const { html } = await get(`/add/${tags.code}`, SERVICES.iMessage);
    check("HTML in a name is shown as text, never as HTML", !html.includes("<b>Tom"), "found a raw <b> tag");
  }
  const emojiCard = await checkCard("/add, a name with emoji and Chinese characters", `/add/${emoji.code}`, "Zoë 🎧 李小龙 invited you to Radia");
  const longCard = await checkCard("/add, a 30-letter one-word name", `/add/${long.code}`, "Bartholomewfitzgeraldsonvanxyz invited you to Radia");
  const wideCard = await checkCard("/add, a name of wide capitals", `/add/${wide.code}`, "WWWWWWWWWWWW invited you to Radia");
  const pairsCard = await checkCard("/add, a name with tucked letter pairs", `/add/${pairs.code}`, "Tom Wendy Yates invited you to Radia");
  await checkCard("/add with a group's code", `/add/${groupCode}`, `Join ${groupName} on Radia`);

  console.log("\nUnknown codes");
  const unknownCard = await checkCard("/add, an unknown code", "/add/ZZZZ2222", GENERAL_TITLE);
  const otherUnknownCard = await checkCard("/join, an unknown code", "/join/ZZZZ2223", GENERAL_TITLE);
  await checkCard("/join, a malformed 20-character code", "/join/AAAAAAAAAAAAAAAAAAAA", GENERAL_TITLE);
  {
    const { response } = await get("/add/%3Cscript%3E", SERVICES.iMessage);
    check("/add/<script>: no server error", response.status < 500, `got ${response.status}`);
  }

  // The preview page and the redirect to sign-up share one address, so
  // neither may be kept and handed to the other, whichever asks first.
  console.log("\nPreview services and people asking for the same link");
  {
    const { response } = await get(`/add/${mary.code}`, SERVICES.iMessage);
    const caching = response.headers.get("cache-control") ?? "";
    check("The preview page is never kept for others (private, no-store)", /private/.test(caching) && /no-store/.test(caching), `cache-control ${caching}`);
  }
  for (const [path, first, then, expectCard] of [
    [`/add/ZZZZ2232`, SERVICES.iMessage, PEOPLE["Safari on an iPhone"], false],
    [`/join/ZZZZ2233`, PEOPLE["Safari on an iPhone"], SERVICES["WhatsApp (Android)"], true],
  ]) {
    await get(path, first);
    const { response, html } = await get(path, then);
    const location = response.headers.get("location") ?? "";
    check(
      expectCard
        ? `${path.slice(0, 5)}: a preview service straight after a person still gets the card`
        : `${path.slice(0, 4)}: a person straight after a preview service still goes to sign-up`,
      expectCard
        ? response.status === 200 && metas(html).ogTitle === GENERAL_TITLE && !/HIT/.test(response.headers.get("x-vercel-cache") ?? "")
        : response.status === 307 && location.includes("/signup?code="),
      `got ${response.status} ${location} x-vercel-cache ${response.headers.get("x-vercel-cache")}`,
    );
  }

  // Logged in, an invite link is still the one-tap page, even for a browser
  // that calls itself a preview service: only logged-out visitors get cards.
  console.log("\nA logged-in person");
  {
    const cookie = await sessionCookie(mary);
    for (const [who, agent] of [
      ["Safari", PEOPLE["Safari on an iPhone"]],
      ["a preview service's User-Agent", SERVICES.iMessage],
    ]) {
      const { response, html } = await get(`/add/${sunny.code}`, agent, { headers: { cookie } });
      check(
        `Logged in (${who}): the Add friend page, not the card`,
        response.status === 200 && html.includes("Add friend") && html.includes(sunny.name) && metas(html).ogTitle !== `${sunny.name} invited you to Radia`,
        `got ${response.status} ${response.headers.get("location") ?? ""}, title ${JSON.stringify(metas(html).ogTitle)}`,
      );
    }
  }

  console.log("\nThe pictures");
  for (const [label, card, name] of [
    ["the group", groupCard, "group"],
    ["HTML in a name", tagsCard, "html"],
    ["emoji and Chinese characters", emojiCard, "emoji"],
    ["a 30-letter word", longCard, "long-word"],
    ["wide capitals", wideCard, "wide"],
    ["tucked letter pairs", pairsCard, "pairs"],
  ]) {
    if (card?.ogImage) await checkPicture(label, card.ogImage, name);
  }
  const maryCard = metas((await get(`/add/${mary.code}`, SERVICES.iMessage)).html);
  check(
    "A friend's picture is the code's own, ending with a fingerprint of the name",
    pathOf(maryCard.ogImage).startsWith(`/invite-preview/add/${mary.code}/card/`) && /\/card\/[a-z0-9]{1,16}$/.test(maryCard.ogImage),
    pathOf(maryCard.ogImage),
  );
  const maryPicture = await checkPicture("Mary", maryCard.ogImage, "mary");
  if (ON_VERCEL) {
    const again = await fetchPicture(maryCard.ogImage);
    check("Vercel keeps the friend's picture (served from its cache)", /HIT|STALE/.test(again.vercelCache ?? ""), `x-vercel-cache ${again.vercelCache}`);
  }
  const asPerson = await fetchPicture(maryCard.ogImage, PEOPLE["Safari on an iPhone"]);
  check("The picture is open to a logged-out browser", asPerson.status === 200, `got ${asPerson.status}`);
  const wrong = await fetchPicture(maryCard.ogImage.replace(/\/card\/[a-z0-9]+$/, "/card/zzzzzz"));
  check(
    "A picture address whose fingerprint doesn't match the name goes to the general picture, without drawing",
    wrong.status === 307 && pathOf(wrong.location) === GENERAL_CARD,
    `got ${wrong.status} ${wrong.location}`,
  );
  const withQuery = await fetchPicture(`${maryCard.ogImage}?x=${runId}`);
  check(
    "A picture address with a made-up query string goes to the plain address, without drawing",
    withQuery.status === 307 && new URL(withQuery.location ?? "none:", BASE).href === maryCard.ogImage,
    `got ${withQuery.status} ${withQuery.location}`,
  );
  const properPath = pathOf(maryCard.ogImage);
  const spelt = [
    properPath.replace(mary.code, mary.code.toLowerCase()),
    properPath.replace(mary.code, `${mary.code.slice(0, 4)}-${mary.code.slice(4)}`),
    properPath.replace("/invite-preview/add/", "/invite-preview/join/"),
  ];
  const speltResults = [];
  for (const path of spelt) {
    const result = await fetchPicture(new URL(path, BASE).href);
    const toProper = result.status === 307 && new URL(result.location ?? "none:", BASE).href === maryCard.ogImage;
    speltResults.push({ ...result, toProper });
  }
  check(
    "A picture address with the code written another way (lower case, a dash, /join) goes to the proper address, without drawing",
    speltResults.every((result) => result.toProper),
    // Says only where each went, never the code (it could be written in lower case here).
    speltResults.map((result) => `${result.status} ${result.toProper ? "to the proper address" : "elsewhere"}`).join(", "),
  );

  check("An unknown code's picture is the one shared general picture", pathOf(unknownCard?.ogImage) === GENERAL_CARD, pathOf(unknownCard?.ogImage));
  check("Every unknown code shares it", otherUnknownCard?.ogImage === unknownCard?.ogImage, pathOf(otherUnknownCard?.ogImage));
  const generalPicture = await checkPicture("the general invitation", unknownCard.ogImage, "general");
  check("The general picture isn't Mary's", !generalPicture.buffer.equals(maryPicture.buffer));
  if (emojiCard?.ogImage) {
    // The card's fonts have no Chinese, so it draws the general heading
    // rather than have next/og fetch the characters from elsewhere.
    const emojiPicture = await fetchPicture(emojiCard.ogImage);
    check(
      "A name with characters the card's fonts don't have gets the general heading in its picture",
      emojiPicture.status === 200 && emojiPicture.buffer.equals(generalPicture.buffer),
      `got ${emojiPicture.status}, ${emojiPicture.bytes} bytes`,
    );
  }
  {
    // Emoji are left out of the picture's name, and the title keeps them.
    const sunnyEmojiCard = await checkCard("/add, a name with emoji", `/add/${sunnyEmoji.code}`, "Sunny 🎶 Day 🇬🇧 invited you to Radia");
    const sunnyCard = metas((await get(`/add/${sunny.code}`, SERVICES.iMessage)).html);
    const onlyEmojiCard = await checkCard("/add, a name that's only emoji", `/add/${onlyEmoji.code}`, "🎶🎶 invited you to Radia");
    const [withEmoji, without, onlyEmojiPicture] = await Promise.all(
      [sunnyEmojiCard, sunnyCard, onlyEmojiCard].map((card) => (card?.ogImage ? fetchPicture(card.ogImage) : null)),
    );
    savePicture("name-with-emoji", withEmoji ?? {});
    check(
      "A name with emoji is drawn without them (the same picture as the name without emoji)",
      withEmoji?.status === 200 && without?.status === 200 && withEmoji.buffer.equals(without.buffer),
      `got ${withEmoji?.status} and ${without?.status}`,
    );
    check(
      "A name that's only emoji gets the general heading in its picture",
      onlyEmojiPicture?.status === 200 && onlyEmojiPicture.buffer.equals(generalPicture.buffer),
      `got ${onlyEmojiPicture?.status}`,
    );
  }
  if (ON_VERCEL) {
    const again = await fetchPicture(unknownCard.ogImage);
    check("Vercel keeps the general picture (served from its cache)", /HIT|STALE/.test(again.vercelCache ?? ""), `x-vercel-cache ${again.vercelCache}`);
  }

  console.log("\nThe main site");
  {
    const { response, html } = await get("/", SERVICES.iMessage, { follow: true });
    check("/ (iMessage, following the redirect to log-in): a page", response.status === 200, `got ${response.status}`);
    const card = metas(html);
    check(`/: the title is "Radia"`, card.ogTitle === "Radia", `got ${card.ogTitle}`);
    check("/: the description", card.ogDescription === DESCRIPTION, `got ${card.ogDescription}`);
    check("/: a large picture card", card.twitterCard === "summary_large_image", `got ${card.twitterCard}`);
    check("/: the picture's address is on this site", Boolean(card.ogImage?.startsWith(`${BASE}/`)), `got ${card.ogImage}`);
    if (card.ogImage) {
      await checkPicture("/", card.ogImage, "site");
      if (ON_VERCEL) {
        const again = await fetchPicture(card.ogImage);
        check("Vercel keeps the site's picture (served from its cache)", /HIT|STALE/.test(again.vercelCache ?? ""), `x-vercel-cache ${again.vercelCache}`);
        // Made once, when the site is built, so a made-up ending (?x=1) can't
        // have it drawn again.
        const madeUp = new URL(card.ogImage);
        madeUp.search = `?x=${runId}`;
        const withQuery = await fetchPicture(madeUp.href);
        check(
          "The site's picture with a made-up query string is still served from Vercel's cache, not drawn again",
          withQuery.status === 200 && /HIT|STALE|PRERENDER/.test(withQuery.vercelCache ?? ""),
          `got ${withQuery.status}, x-vercel-cache ${withQuery.vercelCache}`,
        );
      }
    }
  }

  console.log("\nA group's code replaced after its card was seen");
  const groupPictureBefore = await fetchPicture(groupCard.ogImage); // what a chat app would have fetched
  const { data: newCode, error: replaceError } = await client.rpc("new_group_code", { p_group_id: groupId });
  if (newCode) knownCodes.push(newCode);
  check("The group's code is replaced", !replaceError && Boolean(newCode), replaceError?.message);
  const oldCard = await checkCard("/join with the old code", `/join/${groupCode}`, GENERAL_TITLE);
  check("The old code's picture is the shared general one", pathOf(oldCard?.ogImage) === GENERAL_CARD, pathOf(oldCard?.ogImage));
  if (oldCard?.ogImage) {
    const after = await fetchPicture(oldCard.ogImage);
    check("…which doesn't name the group", after.status === 200 && !after.buffer.equals(groupPictureBefore.buffer), `got ${after.status}`);
  }
  if (!ON_VERCEL) {
    // On Vercel the old address is still kept for a day, but nothing links to it any more.
    const old = await fetchPicture(groupCard.ogImage);
    check("The group's old picture address, asked for again, goes to the general picture", old.status === 307 && pathOf(old.location) === GENERAL_CARD, `got ${old.status} ${old.location}`);
  }
  if (newCode) {
    const newCard = await checkCard("/join with the new code", `/join/${newCode}`, `Join ${groupName} on Radia`);
    check("The new code has a picture of its own", pathOf(newCard?.ogImage).startsWith(`/invite-preview/join/${newCode}/card/`), pathOf(newCard?.ogImage));
  }

  await checkOnlyTheName();
}

// A card gives away only the name, even for someone with a friend, a
// private group and a song waiting for the reveal. Then the other ways a
// preview service may ask, and a rename. (From the code-reviewer's checks,
// December 2026.)
async function checkOnlyTheName() {
  console.log("\nOnly the name, for someone with a friend, a group and an upcoming pick");
  const ava = await makePerson("ava", `Ava ${runId}`);
  const bobby = await makePerson("bobby", `Bobby Secretfriend ${runId}`);
  const avaClient = await logIn(ava);
  const bobbyClient = await logIn(bobby);
  const { error: friendError } = await bobbyClient.rpc("add_friend", { p_code: ava.code });
  if (friendError) throw new Error(`Couldn't make Bobby Ava's friend: ${friendError.message}`);
  const groupName = `DB test ${runId} private`;
  const { data: groupId, error: groupError } = await avaClient.rpc("create_group", { p_name: groupName });
  if (groupError) throw new Error(`Couldn't make Ava's group: ${groupError.message}`);
  createdGroupIds.push(groupId);
  const { data: groupRow } = await admin.from("groups").select("invite_code").eq("id", groupId).single();
  const groupCode = groupRow.invite_code;
  knownCodes.push(groupCode);
  const { error: joinError } = await bobbyClient.rpc("join_group", { p_code: groupCode });
  if (joinError) throw new Error(`Couldn't add Bobby to Ava's group: ${joinError.message}`);
  const secretSong = `Secret song ${runId}`;
  const secretCaption = `Secret caption ${runId}`;
  const { error: pickError } = await avaClient.from("picks").insert({
    reveal_at: new Date(Date.now() + 6 * 86_400_000).toISOString(),
    spotify_track_id: "TestTrack0000000000001",
    track_name: secretSong,
    artist_name: "Test artist",
    album_name: "Test album",
    album_art_url: "https://i.scdn.co/image/test",
    spotify_url: "https://open.spotify.com/track/TestTrack0000000000001",
    caption: secretCaption,
  });
  if (pickError) throw new Error(`Couldn't save Ava's pick: ${pickError.message}`);

  const avaTitle = `${ava.name} invited you to Radia`;
  const avaCard = await checkCard("/add, Ava (WhatsApp)", `/add/${ava.code}`, avaTitle, SERVICES["WhatsApp (Android)"]);
  const { html: avaPage } = await get(`/add/${ava.code}`, SERVICES["WhatsApp (Android)"]);
  for (const [what, text] of [
    ["her account's id", ava.id],
    ["her email", ava.email],
    ["her friend's name", bobby.name],
    ["her friend's id", bobby.id],
    ["her upcoming song", secretSong],
    ["her caption", secretCaption],
    ["her group's name", groupName],
  ]) {
    check(`Ava's card doesn't contain ${what}`, avaPage !== "" && !avaPage.includes(text));
  }
  check("Ava's card page's Sign up button keeps the code", avaPage.includes(`href="/signup?code=${ava.code}"`), "no sign-up link with the code");
  const head = avaPage.split("</head>")[0];
  const count = (pattern) => (head.match(pattern) ?? []).length;
  check(
    "Ava's card has exactly one picture for each kind of preview",
    count(/<meta[^>]*property="og:image"/g) === 1 && count(/<meta[^>]*name="twitter:image"/g) === 1,
    `${count(/<meta[^>]*property="og:image"/g)} og:image, ${count(/<meta[^>]*name="twitter:image"/g)} twitter:image`,
  );

  await checkCard("/join, Ava's group (iMessage)", `/join/${groupCode}`, `Join ${groupName} on Radia`);
  const { html: groupPage } = await get(`/join/${groupCode}`, SERVICES.iMessage);
  for (const [what, text] of [
    ["its creator's name", ava.name],
    ["a member's name", bobby.name],
    ["its id", groupId],
  ]) {
    check(`The group's card doesn't contain ${what}`, groupPage !== "" && !groupPage.includes(text));
  }

  console.log("\nOther ways a preview service may ask");
  {
    const { response } = await get(`/add/${ava.code}`, SERVICES["WhatsApp (Android)"], { method: "HEAD" });
    check("HEAD, as WhatsApp: the card page, not sign-up", response.status === 200, `got ${response.status} ${response.headers.get("location") ?? ""}`);
  }
  {
    const { response, html } = await get(`/add/${ava.code}/`, SERVICES["WhatsApp (Android)"], { follow: true });
    check("With a slash on the end: still the card", response.status === 200 && metas(html).ogTitle === avaTitle, `got ${response.status} ${pathOf(response.url)}`);
  }
  {
    const { response, html } = await get(`/add/${ava.code}`, SERVICES["WhatsApp (Android)"], {
      headers: { cookie: "sb-xyz-auth-token=base64-eyJub3QiOiJyZWFsIn0" },
    });
    check(
      "With a made-up login cookie: still the card",
      response.status === 200 && metas(html).ogTitle === avaTitle,
      `got ${response.status} ${response.headers.get("location") ?? ""}`,
    );
  }

  console.log("\nA renamed person");
  const before = avaCard?.ogImage ? await fetchPicture(avaCard.ogImage) : null;
  const renamed = `Ava Renamed ${runId}`;
  const { error: renameError } = await avaClient.from("profiles").update({ display_name: renamed }).eq("id", ava.id);
  check("Ava renames herself", !renameError, renameError?.message);
  const afterCard = metas((await get(`/add/${ava.code}`, SERVICES["WhatsApp (Android)"])).html);
  check("The card's title has the new name", afterCard.ogTitle === `${renamed} invited you to Radia`, `got ${JSON.stringify(afterCard.ogTitle)}`);
  check("The picture's address changes with the name", Boolean(afterCard.ogImage) && afterCard.ogImage !== avaCard?.ogImage);
  const after = afterCard.ogImage ? await fetchPicture(afterCard.ogImage) : null;
  check(
    "The new picture is a different one",
    before?.status === 200 && after?.status === 200 && !after.buffer.equals(before.buffer),
    `got ${before?.status} and ${after?.status}`,
  );
}

try {
  await main();
} catch (error) {
  failures += 1;
  console.error(`\nStopped: ${hideCodes(error.message)}`);
} finally {
  for (const id of createdGroupIds) await admin.from("groups").delete().eq("id", id);
  for (const id of createdUserIds) await admin.from("picks").delete().eq("user_id", id);
  for (const id of createdUserIds) await admin.auth.admin.deleteUser(id);
  const { data } = await admin.auth.admin.listUsers({ page: 1, perPage: 1000 });
  const left = (data?.users ?? []).filter((user) => user.email?.startsWith(EMAIL_PREFIX)).length;
  console.log(`\nRemoved ${createdUserIds.length} test account(s) and ${createdGroupIds.length} group(s); ${left} left.`);
  console.log(failures ? `\n${failures} check(s) failed.` : "\nAll checks passed.");
  process.exitCode = failures ? 1 : 0;
}
