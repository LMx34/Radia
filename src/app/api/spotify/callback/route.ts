import type { NextRequest } from "next/server";

// Stub for /feature spotify-connect: replaced by the implementation.
export async function GET(request: NextRequest): Promise<Response> {
  void request;
  return new Response(null, { status: 200 });
}
