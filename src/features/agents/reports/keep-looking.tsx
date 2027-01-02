"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

// While a report is being written, looks again until it's there.
export function KeepLooking() {
  const router = useRouter();
  useEffect(() => {
    const again = setInterval(() => router.refresh(), 10_000);
    return () => clearInterval(again);
  }, [router]);
  return null;
}
