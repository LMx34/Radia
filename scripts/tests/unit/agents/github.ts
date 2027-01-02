// A pretend GitHub: the pull requests of LMx34/Radia, listed the way GitHub's
// API lists them (filtered by state, sorted, at most 100 a page with links to
// the next page). Anything but that repository's pull requests isn't found,
// and no other address may be called at all.
//
//   vi.stubGlobal("fetch", github.fetch)
//   github.pulls = [rawPullRequest({ number: 1 })]
//   github.instead = (url) => new Response("down", { status: 500 })

export type RawPullRequest = Record<string, unknown> & { number: number; created_at: string; updated_at: string; state: string };

// One as GitHub sends it, merged unless told otherwise.
export function rawPullRequest(changes: Partial<RawPullRequest> = {}): RawPullRequest {
  const number = changes.number ?? 12;
  return {
    number,
    title: `Pull request ${number}`,
    body: `What number ${number} changed`,
    state: "closed",
    draft: false,
    user: { login: "benbalth04", type: "User" },
    author_association: "COLLABORATOR",
    labels: [],
    html_url: `https://github.com/LMx34/Radia/pull/${number}`,
    created_at: "2026-12-10T01:00:00Z",
    updated_at: "2026-12-11T03:00:00Z",
    closed_at: "2026-12-11T02:00:00Z",
    merged_at: "2026-12-11T02:00:00Z",
    ...changes,
  };
}
export const STILL_OPEN = { state: "open", closed_at: null, merged_at: null };
export const CLOSED_UNMERGED = { state: "closed", merged_at: null };

const REPO = "/repos/lmx34/radia/pulls";
const json = (body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json; charset=utf-8", ...headers } });

export const github = {
  pulls: [] as RawPullRequest[],
  // Answers in GitHub's place, unless it gives null.
  instead: null as ((url: URL) => Response | null) | null,

  reset() {
    github.pulls = [];
    github.instead = null;
  },

  fetch: async (input: string | URL | Request): Promise<Response> => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    if (url.origin !== "https://api.github.com") throw new Error(`Nothing but GitHub may be called: ${url.origin}`);
    const replaced = github.instead?.(url);
    if (replaced) return replaced;

    const path = url.pathname.toLowerCase().replace(/\/$/, "");
    if (path !== REPO) return new Response('{"message":"Not Found"}', { status: 404 });
    const asked = (name: string, otherwise: string) => url.searchParams.get(name) ?? otherwise;
    const state = asked("state", "open");
    const by = asked("sort", "created") === "updated" ? "updated_at" : "created_at";
    const newestFirst = asked("direction", url.searchParams.has("sort") && by !== "created_at" ? "asc" : "desc") === "desc";
    const size = Math.min(100, Number(asked("per_page", "30")));
    const page = Number(asked("page", "1"));

    const found = github.pulls
      .filter((pull) => state === "all" || pull.state === state)
      .sort((one, other) => (Date.parse(one[by]) - Date.parse(other[by]) || one.number - other.number) * (newestFirst ? -1 : 1));
    const pages = Math.max(1, Math.ceil(found.length / size));
    const linkTo = (number: number, rel: string) => {
      const link = new URL(url);
      link.searchParams.set("page", String(number));
      return `<${link}>; rel="${rel}"`;
    };
    const links = page < pages ? { link: `${linkTo(page + 1, "next")}, ${linkTo(pages, "last")}` } : undefined;
    return json(found.slice((page - 1) * size, page * size), links);
  },
};
