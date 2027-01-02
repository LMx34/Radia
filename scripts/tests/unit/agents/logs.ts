// What the code under test writes to the server's logs, as text, errors included.
import { vi } from "vitest";

export function watchLogs(): () => string {
  const spies = (["error", "warn", "info", "log", "debug"] as const).map((method) => vi.spyOn(console, method).mockImplementation(() => {}));
  return () =>
    JSON.stringify(
      spies.flatMap((spy) => spy.mock.calls),
      (_key, value) => (value instanceof Error ? { ...value, message: value.message, stack: value.stack, cause: value.cause } : value),
    );
}
