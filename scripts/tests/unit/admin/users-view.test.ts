// The admin centre's Users table (src/features/admin/users-view.tsx): the
// "Activity score" column between "Last seen" and "Visits (7 days)", and the
// table opening sorted by last seen, most recent first.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { AdminUserRow } from "@/features/admin/users-table";
import { UsersView } from "@/features/admin/users-view";

const person = (name: string, changes: Partial<AdminUserRow> = {}): AdminUserRow => ({
  id: `${name}-id`,
  name,
  signUpMethod: "email",
  createdAt: "2026-12-01T00:00:00.000Z",
  lastSeenAt: null,
  activityScore: 0,
  visits7d: 0,
  visits30d: 0,
  friends: 0,
  groups: 0,
  picks: 0,
  likes: 0,
  comments: 0,
  goldenGiven: 0,
  goldenReceived: 0,
  playbacks: 0,
  spotifyOpens: 0,
  mixAnswers: 0,
  mixListens: 0,
  pickRate: null,
  lastFour: null,
  streak: null,
  firstReveal: null,
  revealOpenRate: null,
  revealsSincePick: null,
  ...changes,
});

// The text of each heading, and each row's cells, in order (tags stripped).
function table(users: AdminUserRow[]) {
  const markup = renderToStaticMarkup(createElement(UsersView, { users }));
  const strip = (html: string) => html.replace(/<[^>]*>/g, "").replace(/[▲▼⇅]/g, "").trim();
  const head = markup.slice(markup.indexOf("<thead"), markup.indexOf("</thead>"));
  const headings = [...head.matchAll(/<th[\s>][\s\S]*?<\/th>/g)].map((cell) => strip(cell[0]));
  const sorted = [...head.matchAll(/<th[^>]*aria-sort="(ascending|descending)"[\s\S]*?<\/th>/g)].map((cell) => [
    strip(cell[0]),
    cell[1],
  ]);
  const body = markup.slice(markup.indexOf("<tbody"), markup.indexOf("</tbody>"));
  const rows = [...body.matchAll(/<tr[\s>][\s\S]*?<\/tr>/g)].map((row) =>
    [...row[0].matchAll(/<t[hd][\s>][\s\S]*?<\/t[hd]>/g)].map((cell) => strip(cell[0])),
  );
  return { headings, sorted, rows };
}

describe("the Users view's Activity score column", () => {
  it("sits between 'Last seen' and 'Visits (7 days)'", () => {
    const { headings } = table([person("Ana")]);
    const at = headings.indexOf("Activity score");
    expect(at).toBeGreaterThan(-1);
    expect(headings[at - 1]).toBe("Last seen");
    expect(headings[at + 1]).toBe("Visits (7 days)");
  });

  it("shows each person's score to one decimal place, 0.0 for someone with none", () => {
    const { headings, rows } = table([
      person("Ana", { activityScore: 42.5, lastSeenAt: "2026-12-10T00:00:00.000Z" }),
      person("Bo", { activityScore: 100 }),
      person("Cy", { activityScore: 0 }),
    ]);
    const column = headings.indexOf("Activity score");
    const byName = Object.fromEntries(rows.map((cells) => [cells[0], cells[column]]));
    expect(byName).toEqual({ Ana: "42.5", Bo: "100.0", Cy: "0.0" });
  });
});

describe("the Users view's starting order", () => {
  it("is by last seen, most recent first, with people never seen last", () => {
    const { sorted, rows } = table([
      person("Never", { createdAt: "2026-12-12T00:00:00.000Z" }),
      person("Earlier", { lastSeenAt: "2026-12-02T08:00:00.000Z", createdAt: "2026-11-26T00:00:00.000Z" }),
      person("Latest", { lastSeenAt: "2026-12-13T21:00:00.000Z", createdAt: "2026-11-27T00:00:00.000Z" }),
      person("Middle", { lastSeenAt: "2026-12-09T12:00:00.000Z", createdAt: "2026-12-11T00:00:00.000Z" }),
    ]);
    expect(sorted).toEqual([["Last seen", "descending"]]);
    expect(rows.map((cells) => cells[0])).toEqual(["Latest", "Middle", "Earlier", "Never"]);
  });
});
