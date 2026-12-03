// Intake for incidents opened from the issue form (.github/ISSUE_TEMPLATE/incident.yml).
// For an author on incident_authors.txt it applies `incident`, one `component:<id>` per
// affected component and the declared `status:<state>`, rewrites the body to the first update
// alone (so the body is the update the page shows), and locks the issue so nobody outside the
// repository can comment. Any other issue is left as it is; the page ignores it.
//
// No dependencies: Node's fetch and the event payload GitHub writes to GITHUB_EVENT_PATH.
// Issue text is untrusted and never reaches a shell.
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

export const COMPONENTS = {
  Dashboard: "dashboard",
  API: "api",
  "Live Chat": "live-chat",
  "Knowledge Base Ingestion": "knowledge-base-ingestion",
};

export const STATUSES = {
  "Degraded Performance": "degraded-performance",
  "Partial Outage": "partial-outage",
  "Major Outage": "major-outage",
  "Under Maintenance": "under-maintenance",
};

const COMPONENTS_HEADING = "### Affected components";
const STATUS_HEADING = "### Status";
const UPDATE_HEADING = "### First update";

export function readAllowlist(text) {
  return text
    .split("\n")
    .map((line) => line.replace(/#.*/, "").trim())
    .filter(Boolean)
    .map((login) => login.toLowerCase());
}

// Returns null when the body is not the incident form's, so other issues pass through.
// Throws when it is the form's but cannot be read, so the author hears about it.
export function parseIncidentForm(body) {
  const text = (body ?? "").replace(/\r\n/g, "\n");
  const c = text.indexOf(`${COMPONENTS_HEADING}\n`);
  const s = text.indexOf(`\n${STATUS_HEADING}\n`);
  const u = text.indexOf(`\n${UPDATE_HEADING}\n`);
  if (c !== 0 || s < 0 || u < 0 || !(s < u)) return null;

  const components = text
    .slice(COMPONENTS_HEADING.length + 1, s)
    .split(",")
    .map((name) => name.trim())
    .filter(Boolean)
    .map((name) => {
      if (!(name in COMPONENTS)) throw new Error(`Unknown component "${name}".`);
      return COMPONENTS[name];
    });
  if (components.length === 0) throw new Error("No affected component was chosen.");

  const statusName = text.slice(s + STATUS_HEADING.length + 2, u).trim();
  if (!(statusName in STATUSES)) throw new Error(`Unknown status "${statusName}".`);

  const update = text.slice(u + UPDATE_HEADING.length + 2).trim();
  if (!update || update === "_No response_") throw new Error("The first update is empty.");
  if (/\{(component|symptom|minutes)\}/.test(update)) {
    throw new Error("The first update still has a {placeholder} from the template.");
  }

  return {
    labels: [
      "incident",
      ...[...new Set(components)].map((id) => `component:${id}`),
      `status:${STATUSES[statusName]}`,
    ],
    body: update,
  };
}

async function github(method, path, body) {
  const response = await fetch(`https://api.github.com${path}`, {
    method,
    headers: {
      Accept: "application/vnd.github+json",
      Authorization: `Bearer ${process.env.GITHUB_TOKEN}`,
      "X-GitHub-Api-Version": "2022-11-28",
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!response.ok) {
    throw new Error(`${method} ${path}: ${response.status} ${await response.text()}`);
  }
}

async function main() {
  const event = JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH, "utf8"));
  const issue = event.issue;
  const repo = process.env.GITHUB_REPOSITORY;
  const issuePath = `/repos/${repo}/issues/${issue.number}`;
  const allowlist = readAllowlist(readFileSync("incident_authors.txt", "utf8"));

  if (!allowlist.includes(issue.user.login.toLowerCase())) {
    console.log(`#${issue.number}: ${issue.user.login} is not on incident_authors.txt; ignored.`);
    return;
  }

  let incident;
  try {
    incident = parseIncidentForm(issue.body);
  } catch (error) {
    await github("POST", `${issuePath}/comments`, {
      body: `This incident was not published: ${error.message} Close this issue and open a new one from the Incident form.`,
    });
    throw error;
  }
  if (incident === null) {
    console.log(`#${issue.number}: not an incident form issue; ignored.`);
    return;
  }

  await github("POST", `${issuePath}/labels`, { labels: incident.labels });
  await github("PATCH", issuePath, { body: incident.body });
  await github("PUT", `${issuePath}/lock`);
  console.log(`#${issue.number}: labelled ${incident.labels.join(", ")} and locked.`);
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(error.message);
    process.exit(1);
  });
}
