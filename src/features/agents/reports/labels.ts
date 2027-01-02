import type { ReportSummary } from "./load";

// How a report that wasn't written the usual way is marked.
export const ORIGIN_LABELS: Record<ReportSummary["origin"], string | null> = { written: null, test: "Test report", imported: "Imported" };
