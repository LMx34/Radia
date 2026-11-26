"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

// setTimeout can't wait longer than about 24 days.
const LONGEST_WAIT = 2 ** 31 - 1;

// Fetches the page's data again at a given moment (like the next reveal), so
// a page left open updates by itself.
export function RefreshAt({ time }: { time: number }) {
  const router = useRouter();

  useEffect(() => {
    const wait = time + 1000 - Date.now();
    if (wait > LONGEST_WAIT) return;
    let retry: ReturnType<typeof setInterval> | undefined;
    const timer = setTimeout(
      () => {
        router.refresh();
        // If the server's clock is a little behind, the new week isn't there
        // yet. Keep checking until the page moves on (which ends this effect).
        retry = setInterval(() => router.refresh(), 5000);
      },
      Math.max(0, wait),
    );
    return () => {
      clearTimeout(timer);
      clearInterval(retry);
    };
  }, [time, router]);

  return null;
}
