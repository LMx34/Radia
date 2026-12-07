import type { NextRequest } from "next/server";

// Stub for /feature google-login: replaced by the implementation.
export async function GET(_request: NextRequest): Promise<Response> {
  return new Response(null, { status: 200 });
}
