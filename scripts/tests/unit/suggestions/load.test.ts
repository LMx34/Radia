// Loading "People you might know" for a page view
// (getFriendSuggestions in src/features/suggestions/load.ts): up to
// SUGGESTION_POOL (10) suggestions, best first, of which SUGGESTION_COUNT (5)
// are shown and the rest kept as spares.
import { describe, expect, it } from "vitest";
import { getFriendSuggestions, SUGGESTION_COUNT, SUGGESTION_POOL } from "@/features/suggestions/load";
import { fake } from "../support/fake-supabase";

const row = (index: number) => ({
  user_id: `aaaaaaaa-aaaa-4aaa-8aaa-00000000000${index}`,
  display_name: `Person ${index}`,
  avatar_url: null,
  mutual_count: 10 - index,
});

describe("loading a page view's suggestions", () => {
  it("asks friend_suggestions for 10 (5 shown and 5 spares), and gives all 10 back, best first", async () => {
    const rows = Array.from({ length: 10 }, (_, index) => row(index));
    fake().answer("rpc:friend_suggestions", { data: rows });
    fake().answer("table:group_members", { data: [] });
    const suggestions = await getFriendSuggestions();
    expect(fake().callsFor("rpc:friend_suggestions").map((call) => call.args)).toEqual([[{ max_count: 10 }]]);
    expect(suggestions.map((suggestion) => suggestion.name)).toEqual(rows.map((each) => each.display_name));
    expect({ pool: SUGGESTION_POOL, shown: SUGGESTION_COUNT }).toEqual({ pool: 10, shown: 5 });
  });
});
