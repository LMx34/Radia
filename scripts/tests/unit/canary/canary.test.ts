// Throwaway: proves CI goes red. Never merge.
import { expect, test } from "vitest";

const loose: any = 1;

test("CI catches a failing assertion", () => {
  expect(loose).toBe(2);
});
