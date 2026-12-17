// Stub for /feature spotify-listening: replaced by the implementation.
import { NextResponse, type NextRequest } from "next/server";

// Stub for /feature spotify-listening: replaced by the implementation.
export async function GET(_request: NextRequest, context: { params: Promise<{ id: string }> }): Promise<Response> {
  void context;
  return NextResponse.json({}, { status: 501 });
}
