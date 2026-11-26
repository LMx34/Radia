// Everyone and every pick is identified by a UUID, e.g.
// 3f2b6c1e-8a4d-4f0e-9b7a-2c5d1e9f0a12. Checking the shape first means a
// mistyped address shows "not found" without asking the database.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(value: string): boolean {
  return UUID.test(value);
}
