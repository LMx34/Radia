// Stub for /feature radia-agents-reports: replaced by the implementation.
import "server-only";
import type { ReportFigures } from "./shape";

export async function reportFigures(revealAt: number, now: number): Promise<ReportFigures> {
  void [revealAt, now];
  return {} as ReportFigures;
}
