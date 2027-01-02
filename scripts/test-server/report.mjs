// The test server's standard way of showing a run, the same for every tool
// and every agent:
//
//   Run 20261215-143201-7f3a: FAILED (unit tests)
//   Code: ben/x @ 40afc01 + uncommitted changes · fingerprint 3f9a1c2d4e5f · 3 file(s) changed from origin/main
//
//   ✓ lint            pass   12s  0 error(s), 2 warning(s)   [reused from run …, 31 min ago]
//   ✗ unit tests      fail    4s  310 passed, 2 failed
//       1. scripts/tests/unit/posts/likes.test.ts:42 › likes › counts once
//          AssertionError: expected 2 to be 1
//
//   Next: get_log({ run_id: "…", step: "unit" }) for the full output …

const MARKS = { pass: "✓", fail: "✗", warn: "!", error: "⚠", running: "…", waiting: "⏳", queued: "·", skipped: "–", interrupted: "⚠" };

export function ago(iso, now = Date.now()) {
  const minutes = Math.round((now - Date.parse(iso)) / 60000);
  if (minutes < 1) return "just now";
  if (minutes < 90) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  return hours < 48 ? `${hours} h ago` : `${Math.round(hours / 24)} days ago`;
}

const until = (iso) => new Date(iso).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });

export function codeLine(run, code) {
  const changed = code?.files?.length ?? 0;
  return [
    `Code: ${run.branch} @ ${String(run.head).slice(0, 7)}${run.dirty ? " + uncommitted changes" : ""}`,
    `fingerprint ${String(run.tree).slice(0, 12)}`,
    code ? `${changed} file(s) changed from ${code.baseRef ?? "main"}` : null,
    run.worktree && run.worktree !== "." ? `worktree ${run.worktree}` : null,
  ]
    .filter(Boolean)
    .join(" · ");
}

function failureLines(failures, max) {
  const lines = [];
  failures.slice(0, max).forEach((f, i) => {
    const where = [f.file && `${f.file}${f.line ? `:${f.line}` : ""}`, f.test].filter(Boolean).join(" › ");
    lines.push(`      ${i + 1}. ${where || "(no location)"}`);
    for (const l of String(f.message ?? "").split(/\r?\n/).filter(Boolean).slice(0, max > 10 ? 40 : 4)) lines.push(`         ${l}`);
  });
  if (failures.length > max) lines.push(`      … and ${failures.length - max} more: get_run({ run_id, step }) lists them all.`);
  return lines;
}

// A run as text. `step` limits it to one check and lists all its failures.
export function renderRun(run, { code = null, step = null, now = Date.now(), holder = null } = {}) {
  const steps = step ? run.steps.filter((s) => s.step === step) : run.steps;
  const failedNames = run.steps.filter((s) => ["fail", "error", "interrupted"].includes(s.status) && !(s.supporting && s.status === "fail")).map((s) => s.label);
  const headline =
    run.status === "running"
      ? "RUNNING"
      : run.status === "failed"
        ? `FAILED (${failedNames.join(", ")})`
        : run.status.toUpperCase();
  const out = [`Run ${run.id}: ${headline}`, codeLine(run, code)];
  if (run.requestedBy) out.push(`Asked for by: ${run.requestedBy}`);
  if (run.error) out.push(`Error: ${run.error}`);
  out.push("");

  const width = Math.max(...steps.map((s) => s.label.length), 10) + 2;
  for (const s of steps) {
    const mark = s.stale ? "⚠" : (MARKS[s.status] ?? "?");
    const seconds = s.seconds !== undefined && s.seconds !== null ? `${String(s.seconds).padStart(4)}s` : "      ";
    const args = describeArgs(s.args);
    let note = "";
    if (s.cached) note = `  [reused from run ${s.fromRun}, ${ago(s.finishedAt, now)}${s.expiresAt ? `, valid until ${until(s.expiresAt)}` : ""}]`;
    else if (s.freshReason) note = `  [run fresh: ${s.freshReason}]`;
    out.push(`  ${mark} ${s.label.padEnd(width)}${String(s.status).padEnd(7)}${seconds}  ${s.summary ?? ""}${args}${note}`);
    if (s.supporting) out.push("      (read by the red check, which decides whether these are the right failures)");
    if (s.stale) out.push(`      STALE: ${s.note}`);
    else if (s.note && s.status === "skipped") out.push(`      ${s.note}`);
    if (s.status === "waiting" && holder) out.push(`      waiting for run ${holder.runId} (${holder.step} on ${holder.branch}) to finish`);
    if (["fail", "error", "warn"].includes(s.status) && s.failures?.length) out.push(...failureLines(s.failures, step ? 200 : 8));
  }

  out.push("");
  if (run.status === "running") {
    out.push(`Still running. Call get_run({ run_id: "${run.id}", wait_seconds: 300 }) to wait for it.`);
  } else {
    const source = (name) => run.steps.find((s) => s.step === name)?.fromRun ?? run.id;
    const firstBad = run.steps.find((s) => ["fail", "error", "warn"].includes(s.status) && !(s.supporting && s.status === "fail"));
    if (run.status === "stale") {
      out.push("Not recorded: the code changed during the run. Ask again once the edits are finished.");
    } else if (firstBad) {
      out.push(
        `Next: get_log({ run_id: "${source(firstBad.step)}", step: "${firstBad.step}", grep: "…" }) for the full output, get_diff({ run_id: "${run.id}" }) for the code it ran on.`,
      );
    } else if (run.status === "error" || run.status === "interrupted") {
      out.push("The run didn't finish. Ask again.");
    } else {
      out.push("This is the recorded result for this exact code: reuse it rather than running the checks again.");
    }
  }
  return out.join("\n");
}

function describeArgs(args = {}) {
  const parts = [];
  if (args.expect) parts.push(`--expect ${args.expect}`);
  if (args.files?.length) parts.push(args.files.length > 3 ? `${args.files.length} files` : args.files.join(" "));
  if (args.path) parts.push(args.path);
  if (args.args?.length) parts.push(args.args.join(" "));
  return parts.length ? `  (${parts.join(" ")})` : "";
}

// One line per run, for list_runs.
export function renderRunLine(run, now = Date.now()) {
  const counts = {};
  for (const s of run.steps) counts[s.status] = (counts[s.status] ?? 0) + 1;
  const steps = run.steps.map((s) => `${s.stale ? "⚠" : (MARKS[s.status] ?? "?")}${s.step}${s.cached ? "*" : ""}`).join(" ");
  return `${run.id}  ${run.status.padEnd(9)} ${run.branch}@${String(run.head).slice(0, 7)}${run.dirty ? "+" : " "} ${String(run.tree).slice(0, 10)}  ${steps}${run.requestedBy ? `  (${run.requestedBy})` : ""}  ${ago(run.startedAt, now)}`;
}
