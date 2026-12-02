// Checks comments. On the Feed they open in a sheet that slides up over it:
// from the comment button (with the box ready to type in), "View all N
// comments" and "Add a comment…". Posting keeps you in the sheet, shows the
// comment straight away and updates the post; a failed post gives your words
// back. Deleting (your own, and anyone's on your own pick); closing with ✕,
// a swipe or a tap outside, back exactly where you were. The post's own
// page (for links from elsewhere), with its way back to the Feed, and the
// "not revealed yet" state.
// Run against the local dev server (TEST database).
// Usage: node comments-flow.mjs <project dir> <out dir>
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { sleep, spotifyPick, withEdge } from "./edge-kit.mjs";

const [projectDir, outDir] = process.argv.slice(2);
const { weeklyTimesAround } = await import(pathToFileURL(join(projectDir, "src/features/reveal/weekly-time.ts")).href);
const { REVEAL_SCHEDULE } = await import(pathToFileURL(join(projectDir, "src/config.ts")).href);
const iso = (ms) => new Date(ms).toISOString();

let failures = 0;
function check(label, passed, detail = "") {
  if (!passed) failures += 1;
  console.log(`${passed ? "PASS" : "FAIL"}  ${label}${detail ? ` (${detail})` : ""}`);
}

await withEdge({ projectDir, outDir }, async (kit) => {
  if (process.env.RADIA_BASE_URL) throw new Error("Run this against the local dev server (test database) only.");
  const { previous, next } = weeklyTimesAround(Date.now(), REVEAL_SCHEDULE);

  // Robin and you both have picks from the latest reveal (plus Sam and Alex,
  // so the Feed is long enough to scroll); you also have one for the next.
  const robin = await kit.createExtraPerson("Robin Test");
  const sam = await kit.createExtraPerson("Sam Test");
  const alex = await kit.createExtraPerson("Alex Test");
  const addPick = async (userId, query, revealAt, caption = null) => {
    const { data, error } = await kit.admin
      .from("picks")
      .insert({ ...(await spotifyPick(query)), user_id: userId, reveal_at: iso(revealAt), caption })
      .select("id")
      .single();
    if (error) throw new Error(`Couldn't add a pick: ${error.message}`);
    await sleep(50); // keep their order distinct
    return data;
  };
  await addPick(sam.id, "Dreams Fleetwood Mac", previous);
  const robinPick = await addPick(robin.id, "Dancing Queen ABBA", previous, "Friday feeling");
  const alexPick = await addPick(alex.id, "Golden Hour JVKE", previous);
  const yourPick = await addPick(kit.userId, "Mr. Brightside", previous);
  const upcoming = await addPick(kit.userId, "Wonderwall Oasis", next);

  const post = (pick) => `article[data-post="${pick.id}"]`;
  const sheetOpen = () => kit.evaluate(`!!document.querySelector("dialog[data-sheet][open]")`);
  const waitForSheet = () => kit.waitFor(`!!document.querySelector("dialog[data-sheet][open] [data-sheet-panel]")`, 10000).then(() => sleep(500)).catch(() => {});
  const waitForClosed = () => kit.waitFor(`!document.querySelector("dialog[data-sheet]")`, 5000).then(() => true).catch(() => false);
  const sheetComments = `[...document.querySelectorAll("dialog[data-sheet] [data-comment]")].map((li) => li.innerText.replace(/\\n+/g, " | "))`;
  const preview = (pick) => kit.evaluate(`[...document.querySelectorAll('${post(pick)} [data-comments-preview] > span')].map((line) => line.innerText)`);
  const saved = async (pick) =>
    ((await kit.admin.from("comments").select("body").eq("pick_id", pick.id).order("created_at")).data ?? []).map((row) => row.body);
  const typeInSheet = async (text) => {
    await kit.click("dialog[data-sheet] textarea");
    await kit.type(text);
  };

  // 1. The Feed invites comments, and the comment button opens the sheet
  //    with the box ready to type in, without leaving the Feed.
  await kit.goto("/feed", 4000);
  const invites = await kit.evaluate(`[...document.querySelectorAll("article [data-comments-preview]")].map((button) => button.tagName + "|" + button.innerText.trim())`);
  check("Each post invites a comment: a quiet “Add a comment…”", invites.length === 4 && invites.every((text) => text === "BUTTON|Add a comment…"), JSON.stringify(invites));

  // Scroll so Robin's post is in the middle, to check you come back to the same place.
  await kit.evaluate(`document.querySelector('${post(robinPick)}').scrollIntoView({ block: "center" })`);
  await sleep(300);
  const scrollBefore = await kit.evaluate("Math.round(scrollY)");
  await kit.evaluate(`document.querySelector('${post(robinPick)} [data-action="comments"]').click()`);
  await waitForSheet();
  const opened = await kit.evaluate(`(() => {
    const dialog = document.querySelector("dialog[data-sheet][open]");
    return dialog && {
      title: dialog.querySelector("h2").innerText,
      focused: document.activeElement === dialog.querySelector("textarea"),
      empty: dialog.innerText.includes("No comments yet. Start the conversation!"),
      path: location.pathname,
      hasClose: !!dialog.querySelector("[data-sheet-close]"),
    };
  })()`);
  check("The comment button opens “Comments” over the Feed (no new page)", opened?.title === "Comments" && opened.path === "/feed", JSON.stringify(opened));
  check("...with the box ready to type in (on a phone, the keyboard comes up)", opened?.focused === true);
  check("...saying there are no comments yet, with an ✕ to close it", opened?.empty && opened?.hasClose);
  await kit.shot("comments-sheet-empty");
  check(
    "The box is pinned at the bottom of the sheet, which sits at the bottom of the screen",
    await kit.evaluate(`(() => {
      const panel = document.querySelector("[data-sheet-panel]").getBoundingClientRect();
      const box = document.querySelector("dialog[data-sheet] [data-comment-box]").getBoundingClientRect();
      return Math.abs(panel.bottom - innerHeight) < 2 && panel.bottom - box.bottom < 24;
    })()`),
  );

  // 2. Posting: it shows straight away, the box clears, and you stay put.
  await typeInSheet("   ");
  check("The Post button stays off until there's something to post", await kit.evaluate(`document.querySelector("dialog[data-sheet] [data-comment-box] button[type=submit]").disabled`));
  await kit.evaluate(`(() => { const box = document.querySelector("dialog[data-sheet] textarea"); box.select(); })()`);
  await kit.type("What a tune!");
  await kit.click("dialog[data-sheet] [data-comment-box] button[type=submit]");
  await sleep(150);
  const straightAway = await kit.evaluate(sheetComments);
  check(
    "Posting shows the comment straight away, and the box clears",
    straightAway.length === 1 && straightAway[0].includes("What a tune!") && (await kit.evaluate(`document.querySelector("dialog[data-sheet] textarea").value`)) === "",
    JSON.stringify(straightAway),
  );
  await kit.waitFor(`${sheetComments}.some((text) => text.includes("just now"))`, 15000).catch(() => {});
  check("...then it's saved, with your name and “just now”", (await kit.evaluate(sheetComments))[0]?.includes("Test Viewer · just now | What a tune!") && (await saved(robinPick)).includes("What a tune!"), JSON.stringify(await kit.evaluate(sheetComments)));
  check("...and you're still in the sheet", await sheetOpen());
  check("The post's comments update behind the sheet", JSON.stringify(await preview(robinPick)) === JSON.stringify(["Test Viewer What a tune!"]), JSON.stringify(await preview(robinPick)));
  await kit.shot("comments-sheet-posted");

  // 3. ✕ closes it: back on the Feed, exactly where you were.
  await kit.click("dialog[data-sheet] [data-sheet-close]");
  check("✕ closes the sheet", await waitForClosed());
  check("...and you're back exactly where you were on the Feed", Math.abs((await kit.evaluate("Math.round(scrollY)")) - scrollBefore) <= 2, `${scrollBefore} → ${await kit.evaluate("Math.round(scrollY)")}`);

  // 4. More comments: "View all 3 comments" opens the sheet to read (no keyboard).
  await robin.client.from("comments").insert({ pick_id: robinPick.id, body: "Thanks! Proper banger." });
  await sleep(50);
  await robin.client.from("comments").insert({ pick_id: robinPick.id, body: "Also: Friday feeling all week" });
  await kit.goto("/feed", 4000);
  check(
    "With three comments, the post shows the latest two, then “View all 3 comments”",
    JSON.stringify(await preview(robinPick)) === JSON.stringify(["Robin Test Thanks! Proper banger.", "Robin Test Also: Friday feeling all week", "View all 3 comments"]),
    JSON.stringify(await preview(robinPick)),
  );
  await kit.clickText(`${post(robinPick)} [data-comments-preview] span`, "View all 3 comments");
  await waitForSheet();
  const all = await kit.evaluate(sheetComments);
  check("“View all 3 comments” opens the sheet with all of them, oldest first", all.length === 3 && all[0].includes("What a tune!") && all[2].includes("Friday feeling all week"), JSON.stringify(all));
  check("...without bringing up the keyboard", !(await kit.evaluate(`document.activeElement === document.querySelector("dialog[data-sheet] textarea")`)));
  const deletable = await kit.evaluate(`[...document.querySelectorAll("dialog[data-sheet] [data-comment]")].map((li) => !!li.querySelector('button[aria-label="Delete comment"]'))`);
  check("You can delete only your own comment on someone else's pick", JSON.stringify(deletable) === "[true,false,false]", JSON.stringify(deletable));
  await kit.click('dialog[data-sheet] [data-comment] button[aria-label="Delete comment"]');
  await kit.confirmSheet();
  await sleep(200);
  check(
    "Deleting asks first (in Radia's own sheet), then removes your comment straight away",
    kit.confirms.some(({ title }) => title === "Delete this comment?") && kit.dialogs.length === 0 && (await kit.evaluate(sheetComments)).length === 2,
  );
  await sleep(1500);
  check("...from the database too", !(await saved(robinPick)).includes("What a tune!"));
  check("...and from the post behind", !(await preview(robinPick)).some((line) => line.includes("What a tune!")));

  // 5. Tapping outside closes it.
  await kit.send("Input.dispatchMouseEvent", { type: "mousePressed", x: 195, y: 60, button: "left", clickCount: 1 });
  await kit.send("Input.dispatchMouseEvent", { type: "mouseReleased", x: 195, y: 60, button: "left", clickCount: 1 });
  check("Tapping the dimmed Feed behind closes it", await waitForClosed());

  // 6. On your own pick, you can remove anyone's comment; swiping down closes.
  await robin.client.from("comments").insert({ pick_id: yourPick.id, body: "Not this song again" });
  await kit.goto("/feed", 4000);
  await kit.clickText(`${post(yourPick)} [data-comments-preview] span`, "Not this song again");
  await waitForSheet();
  check("On your own pick, you can delete someone else's comment", await kit.evaluate(`!!document.querySelector('dialog[data-sheet] [data-comment] button[aria-label="Delete comment"]')`));
  await kit.click('dialog[data-sheet] [data-comment] button[aria-label="Delete comment"]');
  await kit.confirmSheet();
  await sleep(1500);
  check("...and it's gone", (await saved(yourPick)).length === 0 && (await kit.evaluate(sheetComments)).length === 0);
  const handle = await kit.evaluate(`(() => { const r = document.querySelector("[data-sheet-panel] > div").getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + 12 }; })()`);
  await kit.send("Input.dispatchMouseEvent", { type: "mousePressed", x: handle.x, y: handle.y, button: "left", clickCount: 1 });
  for (let step = 1; step <= 8; step += 1) {
    await kit.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: handle.x, y: handle.y + step * 28, button: "left", buttons: 1 });
    await sleep(30);
  }
  await kit.send("Input.dispatchMouseEvent", { type: "mouseReleased", x: handle.x, y: handle.y + 224, button: "left", clickCount: 1 });
  check("Swiping the sheet down closes it", await waitForClosed());

  // 7. "Add a comment…" opens it ready to type, too. As the visible part of
  //    the screen shrinks (as when a phone's keyboard comes up), the sheet
  //    stays just above it.
  await kit.clickText(`${post(alexPick)} [data-comments-preview] span`, "Add a comment…");
  await waitForSheet();
  check("“Add a comment…” opens the sheet ready to type", await kit.evaluate(`document.activeElement === document.querySelector("dialog[data-sheet] textarea")`));
  await kit.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 500, deviceScaleFactor: 2, mobile: true });
  await sleep(800);
  const squeezed = await kit.evaluate(`(() => {
    const panel = document.querySelector("[data-sheet-panel]").getBoundingClientRect();
    const box = document.querySelector("dialog[data-sheet] textarea").getBoundingClientRect();
    return { panelBottom: Math.round(panel.bottom), boxBottom: Math.round(box.bottom), visible: Math.round(visualViewport.height), top: Math.round(panel.top) };
  })()`);
  check("When less of the screen is free, the sheet and its box stay in view, at the bottom", squeezed.panelBottom <= squeezed.visible + 1 && squeezed.boxBottom <= squeezed.visible && squeezed.top >= 0, JSON.stringify(squeezed));
  await kit.shot("comments-sheet-short-screen");
  await kit.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await sleep(500);

  // 8. A comment that can't be saved: it goes, and your words come back.
  kit.takeProblems();
  await kit.send("Fetch.enable", { patterns: [{ urlPattern: "*", requestStage: "Request" }] });
  const stopFailing = kit.listen((message) => {
    if (message.method !== "Fetch.requestPaused") return;
    const { requestId, request } = message.params;
    const action = request.method === "POST" && Object.keys(request.headers).some((name) => name.toLowerCase() === "next-action");
    kit.send(action ? "Fetch.failRequest" : "Fetch.continueRequest", action ? { requestId, errorReason: "Failed" } : { requestId }).catch(() => {});
  });
  await kit.type("Offline comment");
  await kit.click("dialog[data-sheet] [data-comment-box] button[type=submit]");
  const gaveBack = await kit
    .waitFor(`document.querySelector("dialog[data-sheet] textarea")?.value === "Offline comment" && document.querySelector("dialog[data-sheet]").innerText.includes("couldn’t post your comment")`, 15000)
    .then(() => true)
    .catch(() => false);
  check("If a comment can't be saved, it goes, and your words come back with a note", gaveBack && (await kit.evaluate(sheetComments)).length === 0);
  stopFailing();
  await kit.send("Fetch.disable");
  const failureProblems = kit.takeProblems().filter((problem) => !/Failed to (load resource|fetch)|ERR_FAILED|fetch failed/i.test(problem));
  check("...with no errors beyond the failed request itself", failureProblems.length === 0, failureProblems.join(" | "));
  for (const type of ["keyDown", "keyUp"]) {
    await kit.send("Input.dispatchKeyEvent", { type, key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
  }
  check("Esc (or the back gesture) closes it too", await waitForClosed());

  // 9. The post's own page (for links from elsewhere): comments under the
  //    post, and a clear way back to the Feed.
  await kit.goto(`/posts/${robinPick.id}`, 4000);
  const page = await kit.evaluate(`(() => ({
    back: document.querySelector("[data-back-link]")?.innerText.trim(),
    heading: document.querySelector("#comments h2")?.innerText,
    comments: [...document.querySelectorAll("#comments [data-comment]")].length,
    box: !!document.querySelector("#comments [data-comment-box] textarea"),
  }))()`);
  check("Opened from a link, the post page shows its comments and a box, with “← Feed”", page.back === "← Feed" && page.heading?.startsWith("COMMENTS (2)") && page.comments === 2 && page.box, JSON.stringify(page));
  await kit.click("#comments textarea");
  await kit.type("From the post page");
  await kit.click("#comments [data-comment-box] button[type=submit]");
  await kit.waitFor(`[...document.querySelectorAll("#comments [data-comment]")].some((li) => li.innerText.includes("From the post page") && li.innerText.includes("just now"))`, 15000).catch(() => {});
  check("Commenting there works too", (await saved(robinPick)).includes("From the post page") && (await kit.evaluate(`document.querySelector("#comments h2").innerText`)).startsWith("COMMENTS (3)"));
  await kit.click("[data-back-link]");
  await kit.waitFor(`location.pathname === "/feed"`, 15000).catch(() => {});
  check("“← Feed” goes to the Feed", (await kit.evaluate("location.pathname")) === "/feed");

  // 10. Your upcoming pick: no comments until the reveal.
  await kit.goto(`/posts/${upcoming.id}`);
  const upcomingText = await kit.evaluate(`document.querySelector("#comments")?.innerText ?? ""`);
  check("Before the reveal, comments aren't open yet", upcomingText.includes("Comments open once it’s revealed.") && !(await kit.evaluate(`!!document.querySelector("#comments textarea")`)));

  const problems = kit.takeProblems();
  check("No browser errors or warnings", problems.length === 0, problems.join(" | "));
});

console.log(failures === 0 ? "\nAll comment checks passed." : `\n${failures} comment check(s) failed.`);
process.exitCode = failures ? 1 : 0;
