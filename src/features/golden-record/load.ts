import "server-only";

// Stub for /feature golden-record: replaced by the implementation.
export async function getGoldenRecordCounts(pickIds: string[]): Promise<Map<string, number>> {
  void pickIds;
  return new Map();
}
