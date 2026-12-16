// Where the build reads its inputs: this repository's git history (Upptime's history/*.yml),
// Upptime's summary, our probe's last result, and the GitHub API (incident issues, Upptime runs).

import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";

function git(args, input) {
  return execFileSync("git", args, { encoding: "utf8", input, maxBuffer: 256 * 1024 * 1024 });
}

// `git cat-file --batch` for many objects in one process: [content or null], in order.
function catFiles(specs) {
  const out = execFileSync("git", ["cat-file", "--batch"], { input: specs.map((s) => `${s}\n`).join(""), maxBuffer: 256 * 1024 * 1024 });
  const contents = [];
  let offset = 0;
  for (let i = 0; i < specs.length; i++) {
    const headerEnd = out.indexOf(0x0a, offset);
    const header = out.subarray(offset, headerEnd).toString("utf8");
    offset = headerEnd + 1;
    if (header.endsWith(" missing")) {
      contents.push(null);
      continue;
    }
    const size = Number(header.split(" ")[2]);
    contents.push(out.subarray(offset, offset + size).toString("utf8"));
    offset += size + 1;
  }
  return contents;
}

function field(yml, name) {
  const match = new RegExp(`^${name}:\\s*(\\S+)\\s*$`, "m").exec(yml);
  return match ? match[1] : null;
}

// Every committed version of history/<slug>.yml, oldest first: [{ at, status }], plus when
// monitoring started (the first version's startTime, else its commit time). The checkout needs
// full history (fetch-depth: 0); a shallow clone only sees the newest change.
export function upptimeHistory(slug) {
  const path = `history/${slug}.yml`;
  const log = git(["log", "--reverse", "--format=%H %cI", "--", path]).trim();
  if (!log) return { transitions: [], start: null };
  const commits = log.split("\n").map((line) => {
    const [sha, at] = line.split(" ");
    return { sha, at };
  });
  const contents = catFiles(commits.map((c) => `${c.sha}:${path}`));
  const transitions = [];
  let firstStart = null;
  commits.forEach((commit, i) => {
    const status = contents[i] && field(contents[i], "status");
    if (!status) return;
    if (transitions.length === 0) firstStart = field(contents[i], "startTime");
    transitions.push({ at: commit.at, status });
  });
  const startCandidates = [firstStart, transitions[0]?.at].filter((v) => v && !Number.isNaN(Date.parse(v)));
  const start = startCandidates.length
    ? new Date(Math.min(...startCandidates.map((v) => Date.parse(v)))).toISOString()
    : null;
  return { transitions, start };
}

// history/summary.json -> { slug: dailyMinutesDown }
export function dailyMinutesDown(file = "history/summary.json") {
  if (!existsSync(file)) return {};
  const summary = JSON.parse(readFileSync(file, "utf8"));
  return Object.fromEntries(summary.map((site) => [site.slug, site.dailyMinutesDown ?? {}]));
}

export function readJson(file, fallback = null) {
  return existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : fallback;
}

async function github(path, token) {
  const headers = { Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28" };
  if (token) headers.Authorization = `Bearer ${token}`;
  const results = [];
  let url = `https://api.github.com${path}`;
  for (let page = 0; url && page < 20; page++) {
    const response = await fetch(url, { headers });
    if (!response.ok) throw new Error(`GET ${url}: ${response.status}`);
    const body = await response.json();
    results.push(...(Array.isArray(body) ? body : body.workflow_runs ?? []));
    url = /<([^>]+)>;\s*rel="next"/.exec(response.headers.get("link") ?? "")?.[1] ?? null;
    if (!Array.isArray(body)) break; // runs: the newest page is enough
  }
  return results;
}

// Incident issues and their comments. The author filter is applied by the caller.
export async function incidentIssues(repo, token) {
  const issues = await github(`/repos/${repo}/issues?labels=incident&state=all&per_page=100`, token);
  return Promise.all(
    issues
      .filter((issue) => !issue.pull_request)
      .map(async (issue) => ({
        issue,
        comments: issue.comments > 0 ? await github(`/repos/${repo}/issues/${issue.number}/comments?per_page=100`, token) : [],
      })),
  );
}

// Start times of Upptime's latest successful runs ("Uptime CI", uptime.yml).
export async function upptimeRuns(repo, token) {
  const runs = await github(`/repos/${repo}/actions/workflows/uptime.yml/runs?status=success&per_page=100`, token);
  return runs.map((run) => run.run_started_at ?? run.created_at).filter(Boolean);
}
