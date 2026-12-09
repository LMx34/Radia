import type { NextRequest } from "next/server";

// Stub for /feature spotify-opens: replaced by the implementation.
export async function POST(request: NextRequest): Promise<Response> {
  void request;
  return new Response(null, { status: 501 });
}
