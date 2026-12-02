"use client";

import { usePathname } from "next/navigation";
import { useEffect } from "react";
import { isRunningAsApp } from "@/features/first-run/memory";
import { PLACE_KEY, RESUMABLE_PATH, RESUME_COOKIE, RESUME_WITHIN_S, type Place } from "@/features/navigation/resume";

// In the Home Screen app: notes where you are as you move around, scroll
// and leave, and when Radia has just opened on the page you were last on,
// scrolls back to where you were (see src/features/navigation/resume.ts). It sits in the
// logged-in layout, which stays put as you move between pages, so it first
// runs when Radia opens.
export function ResumeTracker() {
  const pathname = usePathname();

  useEffect(() => {
    if (isRunningAsApp()) scrollBack();
  }, []);

  useEffect(() => {
    if (!isRunningAsApp()) return;
    notePlace(); // the page you've just arrived on
    let timer: ReturnType<typeof setTimeout> | undefined;
    const noteNow = () => {
      clearTimeout(timer);
      notePlace();
    };
    const noteSoon = () => {
      clearTimeout(timer);
      timer = setTimeout(notePlace, 400);
    };
    const onHide = () => {
      if (document.visibilityState === "hidden") noteNow();
    };
    window.addEventListener("scroll", noteSoon, { passive: true });
    document.addEventListener("visibilitychange", onHide);
    window.addEventListener("pagehide", noteNow);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("scroll", noteSoon);
      document.removeEventListener("visibilitychange", onHide);
      window.removeEventListener("pagehide", noteNow);
    };
  }, [pathname]);

  return null;
}

function notePlace() {
  const path = window.location.pathname;
  const resumable = RESUMABLE_PATH.test(path);
  try {
    // The cookie: the page to reopen on, for 30 minutes (none for Home).
    const secure = window.location.protocol === "https:" ? "; secure" : "";
    document.cookie = resumable
      ? `${RESUME_COOKIE}=${encodeURIComponent(path)}; path=/; max-age=${RESUME_WITHIN_S}; samesite=lax${secure}`
      : `${RESUME_COOKIE}=; path=/; max-age=0; samesite=lax${secure}`;
    const post = postInView();
    const place: Place = {
      path,
      scrollY: Math.round(window.scrollY),
      postId: post?.id ?? null,
      postOffset: post?.offset ?? 0,
      at: Date.now(),
    };
    localStorage.setItem(PLACE_KEY, JSON.stringify(place));
  } catch {
    // Not kept; Radia will just open on Home.
  }
}

// On the Feed: the post at the top of the screen (the first that reaches
// past the top third of it), and where its top is.
function postInView(): { id: string; offset: number } | null {
  for (const post of document.querySelectorAll<HTMLElement>("article[data-post]")) {
    const { top, bottom } = post.getBoundingClientRect();
    if (bottom > window.innerHeight / 3) return { id: post.dataset.post ?? "", offset: Math.round(top) };
  }
  return null;
}

// Radia has just opened: if it's on the page you were last on (within 30
// minutes, and not to watch the reveal), scroll back to the post, or the
// point, you were at, once the page's content has arrived.
function scrollBack() {
  let place: Place | null = null;
  try {
    place = JSON.parse(localStorage.getItem(PLACE_KEY) ?? "null");
  } catch {
    return;
  }
  if (
    !place ||
    place.path !== window.location.pathname ||
    window.location.search ||
    !(Date.now() - place.at < RESUME_WITHIN_S * 1000) ||
    (place.scrollY < 1 && !place.postId)
  ) {
    return;
  }
  const { postId, postOffset, scrollY } = place;
  const started = Date.now();
  const attempt = () => {
    if (postId) {
      const post = document.querySelector(`article[data-post="${CSS.escape(postId)}"]`);
      // While the page streams in, React first puts new content in a hidden
      // holder and moves it into place a moment later. Wait for that, or the
      // post's position reads as 0 and the page jumps to the top instead.
      if (post && !post.closest("[hidden]") && post.getClientRects().length > 0) {
        window.scrollTo(0, post.getBoundingClientRect().top + window.scrollY - postOffset);
        return;
      }
    } else if (document.documentElement.scrollHeight >= scrollY + window.innerHeight) {
      window.scrollTo(0, scrollY);
      return;
    }
    if (Date.now() - started < 8000) setTimeout(attempt, 100);
    else if (!postId) window.scrollTo(0, scrollY); // as far as the page goes
  };
  attempt();
}
