// What a Claude call cost (src/features/agents/cost.ts), in millionths of a
// US dollar, from the tokens Claude says it used.
import { describe, expect, it } from "vitest";
import { costInMicrodollars } from "@/features/agents/cost";

const MILLION = 1_000_000;
const SONNET = "claude-sonnet-5-6";
const OPUS = "claude-opus-5-6";

describe("the price of a million tokens", () => {
  it.each([
    [SONNET, "input", { input_tokens: MILLION, output_tokens: 0 }, 2],
    [SONNET, "output", { input_tokens: 0, output_tokens: MILLION }, 10],
    [SONNET, "cache write", { input_tokens: 0, output_tokens: 0, cache_creation_input_tokens: MILLION }, 2.5],
    [SONNET, "cache read", { input_tokens: 0, output_tokens: 0, cache_read_input_tokens: MILLION }, 0.1],
    [OPUS, "input", { input_tokens: MILLION, output_tokens: 0 }, 4],
    [OPUS, "output", { input_tokens: 0, output_tokens: MILLION }, 20],
    [OPUS, "cache write", { input_tokens: 0, output_tokens: 0, cache_creation_input_tokens: MILLION }, 5],
    [OPUS, "cache read", { input_tokens: 0, output_tokens: 0, cache_read_input_tokens: MILLION }, 0.2],
  ] as const)("%s, %s", (model, _kind, usage, dollars) => {
    expect(costInMicrodollars(model, usage)).toBe(dollars * MILLION);
  });
});

describe("a call's cost", () => {
  it("adds up every kind of token, cached ones included", () => {
    const usage = { input_tokens: 1_200, output_tokens: 800, cache_creation_input_tokens: 4_000, cache_read_input_tokens: 30_000 };
    expect(costInMicrodollars(SONNET, usage)).toBe(2_400 + 8_000 + 10_000 + 3_000);
    expect(costInMicrodollars(OPUS, usage)).toBe(4_800 + 16_000 + 20_000 + 6_000);
  });

  it("counts no cached tokens when Claude gives null or leaves them out", () => {
    const usage = { input_tokens: 100, output_tokens: 10 };
    expect(costInMicrodollars(SONNET, usage)).toBe(300);
    expect(costInMicrodollars(SONNET, { ...usage, cache_creation_input_tokens: null, cache_read_input_tokens: null })).toBe(300);
  });

  it("is rounded up to a whole millionth", () => {
    expect(costInMicrodollars(SONNET, { input_tokens: 0, output_tokens: 0, cache_read_input_tokens: 1 })).toBe(1);
    expect(costInMicrodollars(SONNET, { input_tokens: 1, output_tokens: 0, cache_read_input_tokens: 11 })).toBe(4); // 2 + 1.1
    expect(costInMicrodollars(OPUS, { input_tokens: 0, output_tokens: 1, cache_read_input_tokens: 6 })).toBe(22); // 20 + 1.2
  });

  it("is rounded once, on the total, and never up from an exact amount", () => {
    // 2.5 + 0.5 is 3 exactly.
    expect(costInMicrodollars(SONNET, { input_tokens: 0, output_tokens: 0, cache_creation_input_tokens: 1, cache_read_input_tokens: 5 })).toBe(3);
    // Worked out in dollars, these come out a hair over in floating point.
    expect(costInMicrodollars(SONNET, { input_tokens: 0, output_tokens: 0, cache_read_input_tokens: 1230 })).toBe(123);
    expect(costInMicrodollars(SONNET, { input_tokens: 0, output_tokens: 0, cache_creation_input_tokens: 102 })).toBe(255);
    expect(costInMicrodollars(OPUS, { input_tokens: 0, output_tokens: 0, cache_read_input_tokens: 615 })).toBe(123);
  });
});
