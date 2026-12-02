// Stub for /feature db-layer: replaced by the implementation.
export class DbError extends Error {
  code: string | null = null;

  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  constructor(context: string, error: { code?: string; message: string }) {
    super();
  }
}
