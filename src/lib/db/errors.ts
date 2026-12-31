// What the data layer throws when the database returns an error. `code` is
// Postgres's (e.g. "42501" when row-level security refuses), so callers can
// still tell a refusal from a failure; the message says what was being done.
export class DbError extends Error {
  readonly code: string | null;

  constructor(context: string, error: { code?: string; message: string }) {
    super(`${context} failed: ${error.message}`);
    this.name = "DbError";
    this.code = error.code ?? null;
  }
}

type Result<T> = { data: T | null; error: { code?: string; message: string } | null };

// The row a single lookup found, or null. Throws a DbError on an error.
export function one<T>(context: string, { data, error }: Result<T>): T | null {
  if (error) throw new DbError(context, error);
  return data ?? null;
}

// The rows a list found, or []. Throws a DbError on an error.
export function many<T>(context: string, { data, error }: Result<T[]>): T[] {
  if (error) throw new DbError(context, error);
  return data ?? [];
}

// For writes: throws a DbError on an error.
export function done(context: string, { error }: { error: { code?: string; message: string } | null }): void {
  if (error) throw new DbError(context, error);
}

// Writes an error in the server's log, with the database's code if it has
// one, and what was being done if the error doesn't say.
export function logError(error: unknown, what?: string): void {
  const code = error instanceof DbError ? error.code : null;
  const message = error instanceof Error ? error.message : error;
  console.error(...[what, code, message].filter((part) => part !== undefined && part !== null));
}

// For a query a page can do without: logs what went wrong and carries on with
// `fallback`, as in listComments(db, id).catch(orElse([])).
export function orElse<T>(fallback: T): (error: unknown) => T {
  return (error) => {
    logError(error);
    return fallback;
  };
}
