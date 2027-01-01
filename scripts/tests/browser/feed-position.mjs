// Checks that the Feed remembers your place (src/features/navigation/
// feed-place-keeper.tsx) in a real browser at phone size, with scroll
// anchoring off as on an iPhone: Back, "← Back", Home and back, the comments
// sheet, a playing preview stopping, the reveal banner and notification
// starting at the top, unveiled posts staying unveiled, the confetti playing
// once, a deleted post, and a full reload. From the code-reviewer's check of
// the Feed position (#44, December 2026).
//
// It needs npm run dev on the weekly schedule (not DEV_REVEAL_EVERY_MINUTES),
// and makes temporary test accounts with picks for the latest reveal on the
// TEST project, deleted afterwards (see headless.mjs).
//   npm run test:feed-position
import { withBrowser, sleep } from "./headless.mjs";

const { weeklyTimesAround } = await import(new URL("../../../src/features/reveal/weekly-time.ts", import.meta.url).href);
const { REVEAL_SCHEDULE } = await import(new URL("../../../src/config.ts", import.meta.url).href);
const WEEK = 7 * 24 * 3_600_000;
const { previous } = weeklyTimesAround(Date.now(), REVEAL_SCHEDULE);

let failures = 0;
const results = [];
function check(label, ok, detail = "") {
  if (!ok) failures += 1;
  results.push(`${ok ? "PASS" : "FAIL"}  ${label}${ok ? "" : `  (${detail})`}`);
  console.log(results.at(-1));
}
const near = (a, b, tol = 3) => typeof a === "number" && Math.abs(a - b) <= tol;

await withBrowser({}, async (k) => {
  const { admin, viewer, evaluate, waitFor, tap } = k;

  // New accounts get the walkthrough over Home and "Meet the golden record"
  // over the Feed, which would take the taps below.
  const { error: seenError } = await admin
    .from("profiles")
    .update({ preferences: { onboarding: "done", goldenRecordIntro: "seen" } })
    .eq("id", viewer.id);
  if (seenError) throw new Error(`preferences: ${seenError.message}`);

  // Seed: 8 friends, each with a pick for the latest reveal.
  const captions = ["Short", "A much longer caption that wraps onto a second line on a phone screen, for height", null, "Mid-length caption here", "x".repeat(140), null, "Another", "Last one"];
  const picks = [];
  for (let i = 0; i < 8; i += 1) {
    const friend = await k.person(`Test Friend ${i + 1}`);
    const { error: fErr } = await admin.from("friendships").insert([
      { user_id: viewer.id, friend_id: friend.id },
      { user_id: friend.id, friend_id: viewer.id },
    ]);
    if (fErr) throw new Error(`friendship: ${fErr.message}`);
    const { data, error } = await admin.from("picks").insert({
      user_id: friend.id,
      reveal_at: new Date(previous).toISOString(),
      spotify_track_id: `TestTrack${i}`,
      track_name: `Test song ${i + 1}`,
      artist_name: "Test artist",
      album_name: "Test album",
      album_art_url: null,
      spotify_url: `https://open.spotify.com/track/TestTrack${i}`,
      preview_url: i === 3 ? "https://audio-ssl.itunes.apple.com/test.m4a" : null,
      caption: captions[i],
    }).select("id").single();
    if (error) throw new Error(`pick: ${error.message}`);
    picks.push(data.id);
    await sleep(30); // distinct created_at, so the Feed order is stable
  }

  const visiblePosts = () => evaluate(`[...document.querySelectorAll('article[data-post]')].filter(a => a.getClientRects().length).map(a => a.dataset.post)`);
  const inView = () => evaluate(`(() => { for (const a of document.querySelectorAll('article[data-post]')) { if (!a.getClientRects().length) continue; const r = a.getBoundingClientRect(); if (r.bottom > innerHeight / 3) return { id: a.dataset.post, top: Math.round(r.top) }; } return null; })()`);
  const art = (id) => `[...document.querySelectorAll('article[data-post="${id}"]')].find(a => a.getClientRects().length)`;
  const scrollPostTo = async (id, top) => {
    await evaluate(`(() => { window.dispatchEvent(new WheelEvent("wheel")); const a = ${art(id)}; window.scrollTo(0, window.scrollY + a.getBoundingClientRect().top - ${top}); })()`);
    await sleep(700); // let the 150 ms note fire
  };
  const note = async () => JSON.parse((await evaluate(`sessionStorage.getItem('radia:feed-place')`)) ?? "null");
  const waitPath = (p) => waitFor(`location.pathname + location.search === ${JSON.stringify(p)}`);
  const hydrated = () => waitFor(`(() => { const a = document.querySelector('nav a[href="/feed"]'); return Boolean(a && Object.keys(a).some(k => k.startsWith('__reactProps'))); })()`, 60000);
  const tapNav = (href) => tap(`document.querySelector('nav[aria-label="Main"] a[href="${href}"]')`);
  // A user scroll starts with a wheel/touch event, which ends any hold (scrollPostTo sends one).
  // Chrome's scroll anchoring would hide a missing hold; iPhones have none.
  const noAnchoring = () => evaluate(`document.documentElement.style.overflowAnchor = 'none'; document.body.style.overflowAnchor = 'none'; true`);

  await k.goto("/feed");
  await hydrated();
  await waitFor(`document.querySelectorAll('article[data-post]').length >= 8`, 60000);
  // Hide Home's first-run setup window ("Not now") for this tab.
  await evaluate(`sessionStorage.setItem('radia:setup:snoozed', String(Date.now())); true`);
  await sleep(1500);
  const shownReveal = await evaluate(`document.querySelector('header time')?.dateTime ?? null`);
  if (shownReveal !== new Date(previous).toISOString()) {
    throw new Error(`Dev server isn't on the weekly schedule (Feed shows ${shownReveal}); stopping.`);
  }
  await noAnchoring();
  const posts = (await visiblePosts()).filter((id) => picks.includes(id));
  check("Feed shows the 8 seeded posts", posts.length === 8, `got ${posts.length}`);
  const T = posts[3];

  // S1 profile then browser Back. Chrome and Edge put the scroll back by
  // themselves on Back (iPhones don't), so S1, S1b and S7's Back only show
  // that nothing moves you away; S2, S2c, S3 and S4 show the Feed keeping its
  // place. Telling Back from a link is in unit/navigation/coming-back.test.ts.
  await scrollPostTo(T, 100);
  let n = await note();
  check("S1 note saved for the post at the top", n?.postId === T && near(n?.offset, 100) && n?.revealAt === previous, JSON.stringify(n));
  await tap(`${art(T)}.querySelector('header a')`);
  await waitFor(`location.pathname.startsWith('/people/')`);
  await sleep(1500);
  await evaluate(`history.back(); true`);
  await waitPath("/feed");
  await sleep(3500);
  let v = await inView();
  check("S1 Back from a profile: same post, same offset", v?.id === T && near(v?.top, 100), JSON.stringify(v));

  // S1b profile then "← Back" link.
  await tap(`${art(T)}.querySelector('header a')`);
  await waitFor(`location.pathname.startsWith('/people/') && Boolean(document.querySelector('[data-back-link]'))`);
  await sleep(1500);
  await tap(`[...document.querySelectorAll('[data-back-link]')].find(a => a.getClientRects().length)`);
  await waitPath("/feed");
  await sleep(3500);
  v = await inView();
  check("S1b '← Back' from a profile: same post", v?.id === T && near(v?.top, 100), JSON.stringify(v));

  // S2 Home then Feed via the bottom bar.
  await tapNav("/");
  await waitPath("/");
  await sleep(1500);
  await tapNav("/feed");
  await waitPath("/feed");
  await sleep(3500);
  v = await inView();
  check("S2 Home and back via the bottom bar: same post", v?.id === T && near(v?.top, 100), JSON.stringify(v));

  // S2c control (shows S2 is meaningful): with the note removed, Home and back does NOT return to the post.
  await tapNav("/");
  await waitPath("/");
  await sleep(1200);
  await evaluate(`sessionStorage.removeItem('radia:feed-place'); true`);
  await tapNav("/feed");
  await waitPath("/feed");
  await sleep(3000);
  v = await inView();
  check("S2c control: without the note the Feed doesn't come back by itself", !(v?.id === T && near(v?.top, 100)), JSON.stringify(v));
  // ...and opens at the very top, with the "Radia" header and the Midweek Mix
  // bar on screen. (Pull to refresh's dial once sat above the screen, so
  // Next.js scrolled the Feed "into view" and hid them: Lewis, 15 December 2026.)
  const top = await evaluate(`({ scrollY: Math.round(scrollY), header: Math.round(document.querySelector('[data-site-header]').getBoundingClientRect().top) })`);
  check("S2c without the note the Feed opens at the very top, header showing", top.scrollY === 0 && top.header >= 0, JSON.stringify(top));

  // S2d the same from a page scrolled only a little: Next.js leaves that
  // scroll alone (nothing on the Feed starts above the screen), so the Feed
  // starts at the top itself (the code-reviewer's case, 15 December 2026).
  await tapNav("/people");
  await waitPath("/people");
  await sleep(1500);
  await evaluate(`window.dispatchEvent(new WheelEvent("wheel")); window.scrollTo(0, 40); true`);
  await sleep(400);
  await evaluate(`sessionStorage.removeItem('radia:feed-place'); true`);
  await tapNav("/feed");
  await waitPath("/feed");
  await sleep(3000);
  const top2 = await evaluate(`({ scrollY: Math.round(scrollY), header: Math.round(document.querySelector('[data-site-header]').getBoundingClientRect().top) })`);
  check("S2d from People scrolled 40px, without the note: the Feed opens at the very top", top2.scrollY === 0 && top2.header >= 0, JSON.stringify(top2));
  await noAnchoring();
  await scrollPostTo(T, 100);

  // S3 content above grows while coming back (a cover loading late).
  await tapNav("/");
  await waitPath("/");
  await sleep(1200);
  await tapNav("/feed");
  await waitPath("/feed");
  // The posts can stream in after the address changes (the Feed shows a
  // skeleton first). Once one is on screen, the Feed holds its place for
  // 2.5 seconds, so the growth below lands while it's holding.
  await waitFor(`[...document.querySelectorAll('article[data-post]')].some(a => a.getClientRects().length)`);
  await evaluate(`(() => { const d = document.createElement('div'); d.id = 'test-grow'; d.style.height = '420px'; const first = [...document.querySelectorAll('article[data-post]')].find(a => a.getClientRects().length); first.prepend(d); return true; })()`);
  await sleep(1500);
  v = await inView();
  check("S3 content above grows during return: post held in place", v?.id === T && near(v?.top, 100), JSON.stringify(v));
  await sleep(2000);
  await evaluate(`document.getElementById('test-grow')?.remove(); true`);
  await scrollPostTo(T, 100);

  // S4 comments sheet then Esc.
  await tap(`${art(T)}.querySelector('button[aria-label^="Comment on"]')`);
  await waitFor(`Boolean(document.querySelector('dialog[open]'))`);
  await sleep(800);
  await k.key("Escape", "Escape", 27);
  await waitFor(`!document.querySelector('dialog[open]')`);
  await sleep(800);
  v = await inView();
  check("S4 comments sheet open and closed: same post", v?.id === T && near(v?.top, 100), JSON.stringify(v));

  // S5 a playing preview stops on leaving the Feed.
  const playing = await evaluate(`(async () => {
    const audio = ${art(T)}.querySelector('audio');
    if (!audio) return 'no audio element';
    const rate = 8000, seconds = 20, samples = rate * seconds;
    const buf = new ArrayBuffer(44 + samples * 2); const dv = new DataView(buf);
    const w = (o, s) => [...s].forEach((c, i) => dv.setUint8(o + i, c.charCodeAt(0)));
    w(0, 'RIFF'); dv.setUint32(4, 36 + samples * 2, true); w(8, 'WAVE'); w(12, 'fmt ');
    dv.setUint32(16, 16, true); dv.setUint16(20, 1, true); dv.setUint16(22, 1, true); dv.setUint32(24, rate, true);
    dv.setUint32(28, rate * 2, true); dv.setUint16(32, 2, true); dv.setUint16(34, 16, true); w(36, 'data'); dv.setUint32(40, samples * 2, true);
    for (let i = 0; i < samples; i++) dv.setInt16(44 + i * 2, Math.sin(i / 4) * 3000, true);
    audio.src = URL.createObjectURL(new Blob([buf], { type: 'audio/wav' }));
    window.__testAudio = audio;
    await audio.play();
    return audio.paused ? 'paused' : 'playing';
  })()`);
  check("S5 preview playing on the Feed (setup)", playing === "playing", playing);
  await tapNav("/");
  await waitPath("/");
  await sleep(1000);
  const pausedAfter = await evaluate(`window.__testAudio ? window.__testAudio.paused : 'gone'`);
  check("S5 preview stopped after leaving the Feed for Home", pausedAfter === true, String(pausedAfter));
  await tapNav("/feed");
  await waitPath("/feed");
  await sleep(3000);
  await noAnchoring();

  // S6 a newer reveal than the note: top.
  await scrollPostTo(T, 100);
  await tapNav("/");
  await waitPath("/");
  await sleep(800);
  await evaluate(`sessionStorage.setItem('radia:feed-place', JSON.stringify({ revealAt: ${previous - WEEK}, postId: ${JSON.stringify(T)}, offset: 100 })); true`);
  await tapNav("/feed");
  await waitPath("/feed");
  await sleep(3000);
  const y6 = await evaluate(`Math.round(window.scrollY)`);
  n = await note();
  check("S6 note from an older reveal: Feed at the top", y6 <= 2, `scrollY ${y6}`);
  check("S6 older note cleared/replaced", n === null || n.revealAt === previous, JSON.stringify(n));

  // S7 Home's banner -> /feed?reveal=1 starts at the top, despite a saved place.
  await scrollPostTo(T, 100);
  n = await note();
  check("S7 setup: place saved", n?.postId === T, JSON.stringify(n));
  await evaluate(`localStorage.removeItem('radia:seen-reveal'); localStorage.removeItem('radia:reveal-progress'); true`);
  await k.goto("/");
  await hydrated();
  await waitFor(`[...document.querySelectorAll('a[href="/feed?reveal=1"]')].some(a => a.getClientRects().length)`, 30000);
  await sleep(800);
  await tap(`[...document.querySelectorAll('a[href="/feed?reveal=1"]')].find(a => a.getClientRects().length)`);
  await waitPath("/feed?reveal=1");
  await sleep(2500);
  const y7 = await evaluate(`Math.round(window.scrollY)`);
  check("S7 banner: Feed opens at the top", y7 <= 2, `scrollY ${y7}`);
  await noAnchoring();
  // Unveil a few posts by scrolling gently.
  for (let i = 0; i < 4; i += 1) {
    await evaluate(`window.scrollBy(0, 350); true`);
    await sleep(1500);
  }
  const progress = JSON.parse((await evaluate(`localStorage.getItem('radia:reveal-progress')`)) ?? "null");
  const shownBefore = await evaluate(`[...document.querySelectorAll('[data-state]')].filter(e => e.getClientRects().length).map(e => e.dataset.state)`);
  const unveiledCount = shownBefore.filter((s) => s === "shown").length;
  check("S7 some posts unveiled and progress noted", unveiledCount >= 2 && progress?.shown === unveiledCount && progress?.revealAt === previous, `${JSON.stringify(progress)} ${shownBefore}`);
  const allIds = await visiblePosts();
  const P = allIds[Math.max(0, unveiledCount - 2)];
  await scrollPostTo(P, 120);
  const shownAtLeave = (await evaluate(`[...document.querySelectorAll('[data-state]')].filter(e => e.getClientRects().length).map(e => e.dataset.state)`)).filter((s) => s === "shown").length;
  await tap(`${art(P)}.querySelector('header a')`);
  await waitFor(`location.pathname.startsWith('/people/')`);
  await sleep(1500);
  await evaluate(`history.back(); true`);
  await waitPath("/feed?reveal=1");
  await sleep(3500);
  v = await inView();
  const shownAfter = await evaluate(`[...document.querySelectorAll('[data-state]')].filter(e => e.getClientRects().length).map(e => e.dataset.state)`);
  check("S7 Back to /feed?reveal=1: same post", v?.id === P && near(v?.top, 120), JSON.stringify(v));
  check("S7 Back: unveiled posts stay unveiled", shownAfter.slice(0, shownAtLeave).every((s) => s === "shown"), `${shownAtLeave} ${shownAfter}`);

  // S7b the reveal notification (a full navigation to /feed?reveal=1): top, progress kept.
  const progressBefore = JSON.parse((await evaluate(`localStorage.getItem('radia:reveal-progress')`)) ?? "null");
  await k.goto("/feed?reveal=1");
  await hydrated();
  await waitFor(`document.querySelectorAll('article[data-post]').length >= 8`, 60000);
  await sleep(2500);
  const y7b = await evaluate(`Math.round(window.scrollY)`);
  check("S7b notification (full load of the reveal link): top", y7b <= 2, `scrollY ${y7b}`);
  const states7b = await evaluate(`[...document.querySelectorAll('[data-state]')].map(e => e.dataset.state)`);
  check("S7b full load: posts unveiled earlier are unveiled", states7b.slice(0, progressBefore.shown).every((s) => s === "shown"), `${progressBefore.shown} ${states7b}`);

  // S11 the burst: plays once at the end, leaving mid-burst and coming Back doesn't replay it; Replay still works.
  await noAnchoring();
  const burstSel = "[...document.querySelectorAll('span.fixed.inset-0.z-30[aria-hidden]')].filter(e => e.getClientRects().length).length";
  await evaluate(`window.dispatchEvent(new WheelEvent('wheel')); true`);
  for (let i = 0; i < 30; i += 1) {
    const sealedLeft = await evaluate(`document.querySelectorAll('[data-state=sealed]').length`);
    if (sealedLeft === 0) break;
    await evaluate(`(() => { const next = document.querySelector('[data-state=sealed]'); window.scrollTo(0, window.scrollY + next.getBoundingClientRect().top - 200); return true; })()`);
    await sleep(1100);
  }
  let burstCount = 0;
  for (let i = 0; i < 20 && burstCount === 0; i += 1) {
    burstCount = await evaluate(burstSel);
    if (!burstCount) await sleep(100);
  }
  check("S11 the burst plays when the last post unveils", burstCount === 1, String(burstCount));
  await sleep(400); // leave mid-burst (it lasts about 2 s)
  await tapNav("/");
  await waitPath("/");
  await sleep(2500);
  await evaluate(`history.back(); true`);
  await waitPath("/feed?reveal=1");
  await sleep(300);
  const burstAfterBack = await evaluate(burstSel);
  const sealedAfterBack = await evaluate(`document.querySelectorAll('[data-state=sealed]').length`);
  check("S11 Back after leaving mid-burst: no burst replay", burstAfterBack === 0, String(burstAfterBack));
  check("S11 Back: nothing re-sealed", sealedAfterBack === 0, String(sealedAfterBack));
  await sleep(3000); // let the hold finish
  await evaluate(`window.dispatchEvent(new WheelEvent('wheel')); window.scrollTo(0, 0); true`);
  await sleep(600);
  await tap(`[...document.querySelectorAll('button')].find(b => b.textContent.includes('Replay the reveal'))`);
  await sleep(500);
  const sealedAfterReplay = await evaluate(`document.querySelectorAll('[data-state=sealed]').length`);
  check("S11 Replay the reveal starts again (posts re-sealed)", sealedAfterReplay >= 1, String(sealedAfterReplay));
  const progressAfterReplay = JSON.parse((await evaluate(`localStorage.getItem('radia:reveal-progress')`)) ?? "null");
  check("S11 Replay resets the device's progress", progressAfterReplay?.shown === 0 || progressAfterReplay?.shown === 1, JSON.stringify(progressAfterReplay));
  await sleep(1500);

  // S8 Feed evicted from Next's kept pages (4 routes later), then Back x3.
  await tapNav("/");
  await waitPath("/");
  await sleep(1200);
  await tapNav("/feed");
  await waitPath("/feed");
  await sleep(2500);
  await noAnchoring();
  const R = (await visiblePosts())[2];
  await scrollPostTo(R, 150);
  n = await note();
  check("S8 setup: place noted", n?.postId === R && near(n?.offset, 150), JSON.stringify(n));
  await evaluate(`document.querySelector('article[data-post]').dataset.testMark = '1'; true`);
  await tapNav("/people");
  await waitPath("/people");
  await sleep(2500);
  // Your friends are below the screen on People ("People you might know"
  // comes first), and a tap doesn't scroll, so bring the first one into view.
  const friendLink = `[...document.querySelectorAll('main a[href^="/people/"]')].find(a => a.getClientRects().length)`;
  await evaluate(`${friendLink}.scrollIntoView({ block: "center" }); true`);
  await sleep(500);
  await tap(friendLink);
  await waitFor(`location.pathname.startsWith('/people/')`);
  await sleep(2000);
  await tap(`document.querySelector('nav[aria-label="Main"] a[href="/"]')`);
  await waitPath("/");
  await sleep(2000);
  for (let i = 0; i < 3; i += 1) {
    await evaluate(`history.back(); true`);
    await sleep(2000);
  }
  await waitPath("/feed");
  await sleep(4000);
  const evicted = await evaluate(`!document.querySelector('[data-test-mark]')`);
  v = await inView();
  check(`S8 Back to the Feed after ${evicted ? "it was evicted (fresh render)" : "(not evicted)"}: same post`, v?.id === R && near(v?.top, 150), JSON.stringify(v));

  // S9 the noted post was deleted: no crash, stays put.
  await noAnchoring();
  const D = posts[5];
  await scrollPostTo(D, 100);
  await admin.from("picks").delete().eq("id", D);
  await tapNav("/");
  await waitPath("/");
  await sleep(1200);
  await tapNav("/feed");
  await waitPath("/feed");
  await sleep(9500);
  const stillThere = await evaluate(`Boolean(${art(D)})`);
  check(`S9 deleted post (${stillThere ? "still shown from the kept page" : "gone after refetch"}): no errors`, k.problems.filter((p) => p.startsWith("exception")).length === 0, k.problems.join(" | "));
  await evaluate(`window.scrollBy(0, 30); true`);
  await sleep(700);
  n = await note();
  check("S9 after giving up, scrolling notes a new place", n !== null && n.postId !== "" && n.revealAt === previous, JSON.stringify(n));

  // S10 a full page load by Back (navigation type back_forward).
  await noAnchoring();
  const Q = (await visiblePosts())[4];
  await scrollPostTo(Q, 90);
  await evaluate(`window.__testMarker = 1; true`);
  await k.goto("/settings");
  await sleep(2000);
  const loaded = k.send("Page.navigateToHistoryEntry", { entryId: (await k.send("Page.getNavigationHistory")).entries.at(-2).id });
  await loaded;
  await waitPath("/feed");
  await waitFor(`document.querySelectorAll('article[data-post]').length >= 7`, 60000);
  await sleep(4000);
  const navType = await evaluate(`(window.__testMarker ? 'bfcache ' : 'reloaded ') + performance.getEntriesByType('navigation')[0]?.type`);
  v = await inView();
  check(`S10 Back after a full load elsewhere (${navType}): same post`, v?.id === Q && near(v?.top, 90), JSON.stringify(v));

  check("No page exceptions or console errors overall", k.problems.length === 0, k.problems.join(" | ").slice(0, 600));
}).catch((error) => {
  // A problem outside the checks themselves: no browser, no dev server…
  console.error(`\nStopped: ${error.message}`);
  failures += 1;
});

console.log(failures ? `\n${failures} failed` : "\nAll passed");
process.exitCode = failures ? 1 : 0;
