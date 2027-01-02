// Turning each check's raw output into the test server's standard shape:
//
//   { summary: "310 passed, 2 failed", failures: [{ file, line, test, message }] }
//
// `failures` lists what went wrong, most useful first; `file` and `line` are
// filled in when the output says where. Every parser is pure (text or JSON
// in, the shape out), so they're unit tested in
// scripts/tests/unit/tooling/test-server.test.ts.

const ANSI = /\u001b\[[0-9;?]*[A-Za-z]/g;
export const stripAnsi = (text) => String(text ?? "").replace(ANSI, "");

const slash = (path) => String(path ?? "").replaceAll("\\", "/");
const clip = (text, max = 400) => {
  const t = String(text ?? "").trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
};

// The repo-relative form of `path`, if it's inside `projectDir`.
export function repoRelative(path, projectDir) {
  const p = slash(path);
  const root = slash(projectDir).replace(/\/$/, "");
  return p.toLowerCase().startsWith(`${root.toLowerCase()}/`) ? p.slice(root.length + 1) : p;
}

// The last `count` non-empty lines of some output, for checks that have no
// structured format of their own.
export function tail(output, count = 25) {
  return stripAnsi(output)
    .split(/\r?\n/)
    .filter((line) => line.trim())
    .slice(-count)
    .join("\n");
}

// Vitest's JSON report (--reporter=json).
export function parseVitest(report, projectDir) {
  const failures = [];
  let passed = 0;
  let failed = 0;
  let skipped = 0;
  for (const file of report?.testResults ?? []) {
    const path = repoRelative(file.name, projectDir);
    const tests = file.assertionResults ?? [];
    if (!tests.length && file.status !== "passed") {
      failed += 1;
      failures.push({ file: path, line: null, test: "(the whole file didn't load)", message: clip(stripAnsi(file.message)) });
      continue;
    }
    for (const test of tests) {
      if (test.status === "passed") passed += 1;
      else if (test.status === "failed") {
        failed += 1;
        const message = stripAnsi(test.failureMessages?.[0] ?? "");
        failures.push({
          file: path,
          line: test.location?.line ?? lineIn(message, path),
          test: [...(test.ancestorTitles ?? []), test.title].join(" › "),
          message: clip(message.split(/\r?\n\s+at /)[0]),
        });
      } else skipped += 1;
    }
    if (tests.length && file.status === "failed" && file.message) {
      failures.push({ file: path, line: null, test: "(file hooks)", message: clip(stripAnsi(file.message)) });
    }
  }
  const parts = [`${passed} passed`];
  if (failed) parts.push(`${failed} failed`);
  if (skipped) parts.push(`${skipped} skipped`);
  return { summary: parts.join(", "), failures };
}

// The line of `path` named in a stack trace, if any.
function lineIn(stack, path) {
  const name = path.split("/").pop()?.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  if (!name) return null;
  const match = new RegExp(`${name}:(\\d+):\\d+`).exec(slash(stack));
  return match ? Number(match[1]) : null;
}

// ESLint's JSON format (--format json).
export function parseEslint(report, projectDir) {
  const failures = [];
  let errors = 0;
  let warnings = 0;
  for (const file of Array.isArray(report) ? report : []) {
    for (const m of file.messages ?? []) {
      if (m.severity === 2) errors += 1;
      else warnings += 1;
      if (m.severity === 2) {
        failures.push({
          file: repoRelative(file.filePath, projectDir),
          line: m.line ?? null,
          test: m.ruleId ?? "(parse error)",
          message: clip(m.message),
        });
      }
    }
  }
  return { summary: `${errors} error(s), ${warnings} warning(s)`, failures };
}

// Every ESLint message, one per line, for the log.
export function eslintListing(report, projectDir) {
  const lines = [];
  for (const file of Array.isArray(report) ? report : []) {
    for (const m of file.messages ?? []) {
      lines.push(`${repoRelative(file.filePath, projectDir)}:${m.line ?? 0}:${m.column ?? 0}  ${m.severity === 2 ? "error" : "warning"}  ${m.message}  (${m.ruleId ?? "parse"})`);
    }
  }
  return lines.length ? `ESLint messages:\n${lines.join("\n")}` : "ESLint: no messages.";
}

// tsc's output: `path(line,col): error TS1234: message`.
export function parseTsc(output) {
  const failures = [];
  for (const line of stripAnsi(output).split(/\r?\n/)) {
    const m = /^(.+?)\((\d+),\d+\): error (TS\d+): (.*)$/.exec(line.trim());
    if (m) failures.push({ file: slash(m[1]), line: Number(m[2]), test: m[3], message: clip(m[4]) });
  }
  return { summary: failures.length ? `${failures.length} type error(s)` : "no type errors", failures };
}

// The older scripts' PASS/FAIL lines (test:logic, test:db, test:notifications,
// test:feed-position, test:link-previews, and most review tests). A FAIL
// line's indented follow-on lines (got/wanted) become part of its message,
// and the nearest section heading before it becomes its file.
export function parsePassFail(output) {
  const lines = stripAnsi(output).split(/\r?\n/);
  const failures = [];
  let passed = 0;
  let section = null;
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const m = /^\s*(PASS|FAIL)\b\s*(.*)$/.exec(line);
    if (!m) {
      if (/^\S.*[^.:]$/.test(line) && !/^(>|npm |Note:|Checking |Creating )/.test(line) && line.length < 80) section = line.trim();
      continue;
    }
    if (m[1] === "PASS") {
      passed += 1;
      continue;
    }
    const extra = [];
    const indent = /^\s*/.exec(line)[0].length;
    while (i + 1 < lines.length && /^\s*/.exec(lines[i + 1])[0].length > indent + 2 && !/^\s*(PASS|FAIL)\b/.test(lines[i + 1])) {
      extra.push(lines[i + 1].trim());
      i += 1;
    }
    failures.push({ file: section, line: null, test: clip(m[2], 200), message: clip(extra.join(" | ")) });
  }
  const summary = passed || failures.length ? `${passed} passed${failures.length ? `, ${failures.length} failed` : ""}` : "";
  return { summary, failures };
}

// scripts/gate/red-check.mjs's own output.
export function parseRedCheck(output) {
  const lines = stripAnsi(output).split(/\r?\n/);
  const verdict = lines.find((l) => /^Red check:/.test(l)) ?? "";
  const failures = lines
    .filter((l) => /^\s+- /.test(l))
    .map((l) => {
      const text = l.replace(/^\s+- /, "");
      const m = /^(.+?) › (.+?): (.*)$/.exec(text);
      return m ? { file: m[1], line: null, test: m[2], message: clip(m[3]) } : { file: null, line: null, test: "", message: clip(text) };
    });
  const counts = {};
  for (const l of lines) {
    const m = /^(pass|assertion|wrong-error|crash|skipped)\s+(new|old)\s/.exec(l);
    if (m) counts[m[1]] = (counts[m[1]] ?? 0) + 1;
  }
  const breakdown = Object.entries(counts).map(([k, v]) => `${v} ${k}`).join(", ");
  // Files whose older tests could only be told by their titles, which can
  // call an older test new.
  const titlesOnly = lines.map((l) => /^Titles only: (\S+)/.exec(l)?.[1]).filter(Boolean);
  const note = titlesOnly.length ? `older tests told by title only in ${titlesOnly.join(", ")}` : "";
  return { summary: [verdict.replace(/^Red check:\s*/, ""), breakdown, note].filter(Boolean).join(" · "), failures };
}

// scripts/gate/lock-check.mjs's output.
export function parseLockCheck(output) {
  const lines = stripAnsi(output).split(/\r?\n/);
  const verdict = lines.find((l) => /^Lock check:/.test(l)) ?? "";
  const failures = lines.filter((l) => /^\s+- /.test(l)).map((l) => ({ file: null, line: null, test: "", message: clip(l.replace(/^\s+- /, "")) }));
  return { summary: verdict.replace(/^Lock check:\s*/, ""), failures };
}

// `npm audit`'s summary line.
export function parseAudit(output) {
  const line = stripAnsi(output)
    .split(/\r?\n/)
    .find((l) => /vulnerabilit/i.test(l) && /\d|found 0/i.test(l));
  return { summary: line?.trim() ?? "", failures: [] };
}

// `next build`: the lines around the first error.
export function parseBuild(output, failed) {
  if (!failed) {
    const routes = (stripAnsi(output).match(/^[├└┌]\s/gm) ?? []).length;
    return { summary: routes ? `built (${routes} routes)` : "built", failures: [] };
  }
  const lines = stripAnsi(output).split(/\r?\n/);
  const at = lines.findIndex((l) => /(Type error|Error:|Failed to compile|error TS|Module not found)/.test(l));
  const excerpt = at === -1 ? tail(output, 20) : lines.slice(Math.max(0, at - 2), at + 15).join("\n");
  const where = /(\.\/)?([\w./@-]+\.(?:tsx?|mjs|jsx?|css)):(\d+)/.exec(excerpt);
  return {
    summary: "build failed",
    failures: [{ file: where ? where[2] : null, line: where ? Number(where[3]) : null, test: "next build", message: clip(excerpt, 1500) }],
  };
}
