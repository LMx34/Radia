import type { NextRequest } from "next/server";

// Stub for /feature playback-tracking: replaced by the implementation.
export async function POST(_request: NextRequest): Promise<Response> {
  return new Response(null, { status: 501 });
}
