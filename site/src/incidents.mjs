// Incidents are GitHub issues in this repository (status/README.md, "Incidents").
// Only issues labelled `incident` and opened by a login on incident_authors.txt count, and only
// comments by those logins are updates. Everything else, Upptime's own issues included, is ignored.

import { readAllowlist } from "../../.github/scripts/incident_intake.mjs";
import { COMPONENT_IDS, fromStatusLabel, worst } from "./states.mjs";

export { readAllowlist };

export const STAGES = ["investigating", "identified", "monitoring", "resolved"];

const STAGE_WORD = /^[\s*_~`>#]*(investigating|identified|monitoring|resolved)\b[*_~`]*[ \t]*(?:[:.,;!\-–—][ \t]*)?/i;

// The stage a comment sets (its first word) and the text without that word.
// With no stage word: { stage: null, text } and the incident keeps its stage.
export function parseUpdate(text) {
  const raw = (text ?? "").replace(/\r\n/g, "\n");
  const match = STAGE_WORD.exec(raw);
  if (!match) return { stage: null, text: raw.trim() };
  const rest = raw.slice(match[0].length).trim();
  return { stage: match[1].toLowerCase(), text: rest.charAt(0).toUpperCase() + rest.slice(1) };
}

function isAllowed(login, allowlist) {
  return typeof login === "string" && allowlist.includes(login.toLowerCase());
}

// issue: a GitHub issue object. comments: its comments, any order. allowlist: lower-case logins.
// Returns the incident, or null when the issue does not count.
export function buildIncident(issue, comments, allowlist) {
  if (!issue || issue.pull_request) return null;
  const labels = (issue.labels ?? []).map((l) => (typeof l === "string" ? l : l?.name)).filter(Boolean);
  if (!labels.includes("incident")) return null;
  if (!isAllowed(issue.user?.login, allowlist)) return null;

  const components = COMPONENT_IDS.filter((id) => labels.includes(`component:${id}`));
  const status = worst(labels.map(fromStatusLabel));

  const updates = [{ stage: "investigating", at: issue.created_at, text: (issue.body ?? "").replace(/\r\n/g, "\n").trim() }];
  let stage = "investigating";
  const ordered = [...(comments ?? [])]
    .filter((c) => isAllowed(c.user?.login, allowlist))
    .sort((a, b) => new Date(a.created_at) - new Date(b.created_at));
  for (const comment of ordered) {
    const parsed = parseUpdate(comment.body);
    if (parsed.stage) stage = parsed.stage;
    updates.push({ stage, at: comment.created_at, text: parsed.text });
  }

  const last = updates[updates.length - 1];
  return {
    id: issue.number,
    title: issue.title ?? "",
    url: issue.html_url,
    components,
    status,
    stage,
    open: issue.state === "open" && stage !== "resolved",
    created_at: issue.created_at,
    closed_at: issue.closed_at ?? null,
    updated_at: last.at,
    updates: updates.reverse(), // newest first
  };
}

// issues: [{ issue, comments }]. Returns { ongoing, past }, each newest first.
export function collectIncidents(issues, allowlist) {
  const all = issues.map(({ issue, comments }) => buildIncident(issue, comments, allowlist)).filter(Boolean);
  const newest = (a, b) =>
    new Date(b.closed_at ?? b.updated_at) - new Date(a.closed_at ?? a.updated_at) || b.id - a.id;
  return {
    ongoing: all.filter((i) => i.open).sort((a, b) => new Date(b.updated_at) - new Date(a.updated_at)),
    past: all.filter((i) => !i.open).sort(newest),
  };
}

// The states declared by ongoing incidents, per component id.
export function declaredByComponent(ongoing) {
  const out = Object.fromEntries(COMPONENT_IDS.map((id) => [id, []]));
  for (const incident of ongoing) {
    for (const id of incident.components) if (incident.status) out[id].push(incident.status);
  }
  return out;
}
