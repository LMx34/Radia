import "server-only";
import { headers } from "next/headers";

const HOST = /^[a-z0-9.-]+(:\d{1,5})?$/i;

// This copy of Radia's own address, e.g. https://radia-omega.vercel.app, so
// invite links and QR codes point at the same site: live, preview or the
// computer it's running on. It reads the request, so call it inside
// <Suspense>.
export async function getSiteOrigin(): Promise<string> {
  const requestHeaders = await headers();
  const forwardedHost = requestHeaders.get("x-forwarded-host")?.split(",")[0]?.trim();
  const host = [forwardedHost, requestHeaders.get("host")].find(
    (candidate): candidate is string => Boolean(candidate && HOST.test(candidate)),
  );
  if (!host) return "http://localhost:3000";
  const local = /^(localhost|127\.0\.0\.1)(:|$)/.test(host);
  const forwardedProtocol = requestHeaders.get("x-forwarded-proto")?.split(",")[0]?.trim();
  const protocol = forwardedProtocol === "http" || forwardedProtocol === "https"
    ? forwardedProtocol
    : local ? "http" : "https";
  return `${protocol}://${host}`;
}
