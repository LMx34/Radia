// Checks likes on the Feed: the heart (like, unlike), double-tapping the
// cover (with its heart burst), the heart filling straight away while it
// saves (and going back if saving fails), "Liked by Sam and 1 other" with
// faces, the sheet listing who liked it (and every way of closing it), that
// you can't like your own post, and that you only see likes from people
// you're connected to.
// Run against the local dev server (TEST database).
// Usage: node likes-flow.mjs <project dir> <out dir>
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { sleep, spotifyPick, withEdge } from "./edge-kit.mjs";

const [projectDir, outDir] = process.argv.slice(2);
const { weeklyTimesAround } = await import(pathToFileURL(join(projectDir, "src/features/reveal/weekly-time.ts")).href);
const { REVEAL_SCHEDULE } = await import(pathToFileURL(join(projectDir, "src/config.ts")).href);

let failures = 0;
function check(label, passed, detail = "") {
  if (!passed) failures += 1;
  console.log(`${passed ? "PASS" : "FAIL"}  ${label}${detail ? ` (${detail})` : ""}`);
}

await withEdge({ projectDir, outDir }, async (kit) => {
  if (process.env.RADIA_BASE_URL) throw new Error("Run this against the local dev server (test database) only.");
  const { previous } = weeklyTimesAround(Date.now(), REVEAL_SCHEDULE);

  // Sam and Alex are your friends (and each other's). Robin is Sam's friend,
  // but not yours.
  const sam = await kit.createExtraPerson("Sam Test");
  const alex = await kit.createExtraPerson("Alex Test");
  const robin = await kit.createExtraPerson("Robin Test", { friend: false });
  await kit.admin.from("friendships").insert([
    { user_id: sam.id, friend_id: robin.id },
    { user_id: robin.id, friend_id: sam.id },
    { user_id: sam.id, friend_id: alex.id },
    { user_id: alex.id, friend_id: sam.id },
  ]);

  // Everyone's picks from the latest reveal (added as the server, since the
  // database won't let anyone backdate a pick).
  const picks = {};
  for (const [personId, query] of [
    [sam.id, "Dreams Fleetwood Mac"],
    [alex.id, "Golden Hour JVKE"],
    [kit.userId, "Bohemian Rhapsody Queen"],
  ]) {
    const { data, error } = await kit.admin
      .from("picks")
      .insert({ user_id: personId, reveal_at: new Date(previous).toISOString(), ...(await spotifyPick(query)) })
      .select("id")
      .single();
    if (error) throw new Error(`Couldn't add a pick: ${error.message}`);
    picks[personId] = data.id;
    await sleep(50); // keep their order distinct
  }
  const [samsPick, alexsPick, yourPick] = [picks[sam.id], picks[alex.id], picks[kit.userId]];

  // Likes so far: Robin, then Alex, like Sam's; Sam, then Alex, like yours.
  for (const [person, pick] of [
    [robin, samsPick],
    [alex, samsPick],
    [sam, yourPick],
    [alex, yourPick],
  ]) {
    const { error } = await person.client.from("likes").insert({ pick_id: pick, user_id: person.id });
    if (error) throw new Error(`Couldn't add a like: ${error.message}`);
    await sleep(50);
  }

  const post = (pick) => `article[data-post="${pick}"]`;
  const likedBy = (pick) => kit.evaluate(`document.querySelector('${post(pick)} [data-liked-by] > span:last-child')?.innerText.trim() ?? null`);
  const faces = (pick) => kit.evaluate(`document.querySelectorAll('${post(pick)} [data-liked-by] > span:first-child > span').length`);
  const pressed = (pick) => kit.evaluate(`document.querySelector('${post(pick)} [data-action="like"]')?.getAttribute("aria-pressed") ?? null`);
  const youLiked = async (pick) =>
    Boolean((await kit.admin.from("likes").select("user_id").eq("pick_id", pick).eq("user_id", kit.userId).maybeSingle()).data);
  const waitUntil = async (test, timeoutMs = 15000) => {
    const started = Date.now();
    while (Date.now() - started < timeoutMs) {
      if (await test()) return true;
      await sleep(200);
    }
    return false;
  };
  // Clicks the middle of a post's cover twice, quickly: a double tap.
  const doubleTap = async (pick) => {
    const point = await kit.evaluate(`(() => {
      const cover = document.querySelector('${post(pick)} img[alt^="Album cover"]');
      cover.scrollIntoView({ block: "center" });
      const r = cover.getBoundingClientRect();
      return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
    })()`);
    for (const clickCount of [1, 2]) {
      for (const type of ["mousePressed", "mouseReleased"]) {
        await kit.send("Input.dispatchMouseEvent", { type, x: point.x, y: point.y, button: "left", clickCount });
      }
    }
  };
  // Holds or fails the app's requests to the server (its "server actions").
  const interceptActions = async (handle) => {
    await kit.send("Fetch.enable", { patterns: [{ urlPattern: "*", requestStage: "Request" }] });
    const stop = kit.listen((message) => {
      if (message.method !== "Fetch.requestPaused") return;
      const { requestId, request } = message.params;
      const action =
        request.method === "POST" && Object.keys(request.headers).some((name) => name.toLowerCase() === "next-action");
      if (action) handle(requestId);
      else kit.send("Fetch.continueRequest", { requestId }).catch(() => {});
    });
    return async () => {
      stop();
      await kit.send("Fetch.disable");
    };
  };

  // 1. What the Feed shows.
  await kit.goto("/feed", 4000);
  check("Sam's post: “Liked by Alex Test”, with one face (Robin's like is hidden: you're not connected)", (await likedBy(samsPick)) === "Liked by Alex Test" && (await faces(samsPick)) === 1, `${await likedBy(samsPick)}, ${await faces(samsPick)} face(s)`);
  check("Your post: “Liked by Alex Test and 1 other” (the newest first), with two faces", (await likedBy(yourPick)) === "Liked by Alex Test and 1 other" && (await faces(yourPick)) === 2, await likedBy(yourPick));
  check("A post nobody has liked has no “Liked by” line", (await likedBy(alexsPick)) === null);
  check("Other people's posts have a heart, not filled in", (await pressed(samsPick)) === "false" && (await pressed(alexsPick)) === "false");
  check("Your own post has no heart (you can't like it)", (await pressed(yourPick)) === null);
  await kit.shot("feed-likes");

  // 2. Tapping the heart: it fills in straight away, while saving happens
  //    in the background.
  {
    const held = [];
    const release = await interceptActions((requestId) => held.push(requestId));
    await kit.click(`${post(alexsPick)} [data-action="like"]`);
    await waitUntil(async () => held.length > 0, 10000);
    check(
      "Tapping the heart fills it in straight away, with “Liked by you”, before it's saved",
      held.length > 0 && (await pressed(alexsPick)) === "true" && (await likedBy(alexsPick)) === "Liked by you" && !(await youLiked(alexsPick)),
      `${held.length} held, ${await pressed(alexsPick)}, ${await likedBy(alexsPick)}`,
    );
    await kit.shot("heart-filled");
    for (const requestId of held) await kit.send("Fetch.continueRequest", { requestId }).catch(() => {});
    await release();
    check("...then it's saved", await waitUntil(() => youLiked(alexsPick)));
    await sleep(1500);
    check("...and stays filled in", (await pressed(alexsPick)) === "true" && (await likedBy(alexsPick)) === "Liked by you");
  }

  // 3. Tapping it again unlikes.
  await kit.click(`${post(alexsPick)} [data-action="like"]`);
  check("Tapping it again unlikes: the heart empties and the line goes", (await pressed(alexsPick)) === "false" && (await likedBy(alexsPick)) === null);
  check("...and the like is removed", await waitUntil(async () => !(await youLiked(alexsPick))));
  await sleep(1500);

  // 4. Double-tapping the cover likes it, with a heart burst.
  await doubleTap(alexsPick);
  await sleep(250);
  check("Double-tapping the cover shows a heart burst", await kit.evaluate(`!!document.querySelector('${post(alexsPick)} [data-heart-burst]')`));
  await kit.shot("heart-burst");
  check("...and likes the post", (await pressed(alexsPick)) === "true" && (await waitUntil(() => youLiked(alexsPick))));
  await sleep(1500);
  check("The burst goes away by itself", await kit.evaluate(`!document.querySelector("[data-heart-burst]")`));
  await doubleTap(alexsPick);
  await sleep(250);
  const burstAgain = await kit.evaluate(`!!document.querySelector('${post(alexsPick)} [data-heart-burst]')`);
  await sleep(1500);
  check("Double-tapping a post you've liked bursts again but doesn't unlike it", burstAgain && (await pressed(alexsPick)) === "true" && (await youLiked(alexsPick)));
  await doubleTap(yourPick);
  await sleep(250);
  check("Double-tapping your own post does nothing", await kit.evaluate(`!document.querySelector("[data-heart-burst]")`));
  {
    const { data } = await kit.admin.from("likes").select("user_id").eq("pick_id", yourPick).eq("user_id", kit.userId);
    check("...and saves no like", data.length === 0);
  }

  // 5. If saving fails, the heart goes back and a note says so.
  {
    kit.takeProblems();
    const release = await interceptActions((requestId) =>
      kit.send("Fetch.failRequest", { requestId, errorReason: "Failed" }).catch(() => {}),
    );
    await kit.click(`${post(samsPick)} [data-action="like"]`);
    const wentBack = await waitUntil(async () => (await pressed(samsPick)) === "false" && (await kit.evaluate(`document.querySelector('${post(samsPick)}').innerText.includes("Couldn’t save that. Please try again.")`)), 15000);
    check("If the like can't be saved, the heart goes back and a short note says so", wentBack, `${await pressed(samsPick)}`);
    check("...and nothing was saved", !(await youLiked(samsPick)));
    check("...and “Liked by” is as it was", (await likedBy(samsPick)) === "Liked by Alex Test");
    await release();
    const problems = kit.takeProblems().filter((problem) => !/Failed to (load resource|fetch)|ERR_FAILED|fetch failed/i.test(problem));
    check("...with no errors beyond the failed request itself", problems.length === 0, problems.join(" | "));
    await sleep(4500);
    check("The note goes away after a few seconds", !(await kit.evaluate(`document.querySelector('${post(samsPick)}').innerText.includes("Couldn’t save that")`)));
  }

  // 6. The sheet listing who liked your post, and every way of closing it.
  const sheetOpen = () => kit.evaluate(`!!document.querySelector("dialog[data-sheet][open]")`);
  const openSheet = async () => {
    await kit.click(`${post(yourPick)} [data-liked-by]`);
    await kit.waitFor(`!!document.querySelector("dialog[data-sheet][open]")`, 10000).catch(() => {});
    await sleep(500); // let it slide up
  };
  const waitForClosed = () => kit.waitFor(`!document.querySelector("dialog[data-sheet]")`, 5000).then(() => true).catch(() => false);
  await openSheet();
  const sheet = await kit.evaluate(`(() => {
    const dialog = document.querySelector("dialog[data-sheet][open]");
    if (!dialog) return null;
    const panel = dialog.querySelector("[data-sheet-panel]").getBoundingClientRect();
    return {
      title: dialog.querySelector("h2").innerText,
      people: [...dialog.querySelectorAll("[data-likers] li span.truncate")].map((name) => name.innerText.trim()),
      links: [...dialog.querySelectorAll("[data-likers] a")].map((a) => a.getAttribute("href")),
      atBottom: Math.abs(panel.bottom - innerHeight) < 2,
      scrollLocked: getComputedStyle(document.documentElement).overflow === "hidden",
    };
  })()`);
  check("Tapping “Liked by” opens a sheet: “Likes”, newest first", sheet?.title === "Likes" && JSON.stringify(sheet.people) === JSON.stringify(["Alex Test", "Sam Test"]), JSON.stringify(sheet));
  check("...each name opens their profile", JSON.stringify(sheet?.links) === JSON.stringify([`/people/${alex.id}`, `/people/${sam.id}`]));
  check("...it sits at the bottom of the screen, and the Feed behind can't scroll", sheet?.atBottom && sheet?.scrollLocked);
  await kit.shot("likes-sheet");

  await kit.send("Input.dispatchMouseEvent", { type: "mousePressed", x: 195, y: 80, button: "left", clickCount: 1 });
  await kit.send("Input.dispatchMouseEvent", { type: "mouseReleased", x: 195, y: 80, button: "left", clickCount: 1 });
  check("Tapping the dimmed Feed behind closes it", await waitForClosed());
  check("...and the Feed scrolls again", await kit.evaluate(`getComputedStyle(document.documentElement).overflow !== "hidden"`));

  await openSheet();
  for (const type of ["keyDown", "keyUp"]) {
    await kit.send("Input.dispatchKeyEvent", { type, key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
  }
  check("Esc (or the back gesture) closes it", await waitForClosed());

  await openSheet();
  await kit.click("dialog[data-sheet] [data-sheet-close]");
  check("✕ closes it", await waitForClosed());

  const dragHandle = async (distance) => {
    const start = await kit.evaluate(`(() => {
      const r = document.querySelector("dialog[data-sheet] [data-sheet-panel] > div").getBoundingClientRect();
      return { x: r.x + r.width / 2, y: r.y + 12 };
    })()`);
    await kit.send("Input.dispatchMouseEvent", { type: "mousePressed", x: start.x, y: start.y, button: "left", clickCount: 1 });
    for (let step = 1; step <= 8; step += 1) {
      await kit.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: start.x, y: start.y + (distance * step) / 8, button: "left", buttons: 1 });
      await sleep(30);
    }
    await kit.send("Input.dispatchMouseEvent", { type: "mouseReleased", x: start.x, y: start.y + distance, button: "left", clickCount: 1 });
  };
  await openSheet();
  await dragHandle(30);
  await sleep(600);
  check("A small drag lets it spring back", (await sheetOpen()) && (await kit.evaluate(`Math.abs(document.querySelector("[data-sheet-panel]").getBoundingClientRect().bottom - innerHeight) < 2`)));
  await dragHandle(220);
  check("Swiping it down closes it", await waitForClosed());

  await openSheet();
  await kit.clickText("dialog[data-sheet] [data-likers] a", "Sam Test");
  await kit.waitFor(`location.pathname === "/people/${sam.id}"`, 15000).catch(() => {});
  await sleep(800);
  check(
    "Tapping a name opens their profile, and the sheet is gone",
    (await kit.evaluate("location.pathname")) === `/people/${sam.id}` && !(await kit.evaluate(`!!document.querySelector("dialog[data-sheet][open]")`)),
  );

  // 7. "Reduce motion": the heart just fades in and out.
  await kit.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
  await kit.goto("/feed", 4000);
  await doubleTap(samsPick);
  await sleep(150);
  const animation = await kit.evaluate(`(() => { const heart = document.querySelector("[data-heart-burst] svg"); return heart ? getComputedStyle(heart).animationName : null; })()`);
  check("With “reduce motion” on, the heart fades rather than bursting", animation === "heart-fade", animation);
  check("...and liking still works", await waitUntil(() => youLiked(samsPick)));
  await kit.send("Emulation.setEmulatedMedia", { features: [] });
  await sleep(1500);

  const problems = kit.takeProblems();
  check("No browser errors or warnings", problems.length === 0, problems.join(" | "));
});

console.log(failures === 0 ? "\nAll like checks passed." : `\n${failures} like check(s) failed.`);
process.exitCode = failures ? 1 : 0;
