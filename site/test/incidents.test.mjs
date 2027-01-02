import assert from "node:assert/strict";
import { test } from "node:test";
import {
  buildIncident,
  collectIncidents,
  declaredByComponent,
  parseUpdate,
  readAllowlist,
} from "../src/incidents.mjs";

const allowlist = readAllowlist("# comment\ngppinheiro\nLucas-Couto  # trailing\n\n");

const issue = (over = {}) => ({
  number: 7,
  title: "Live Chat replies fail",
  html_url: "https://github.com/Object2Life/o2l-status/issues/7",
  state: "open",
  user: { login: "gppinheiro" },
  labels: [{ name: "incident" }, { name: "component:live-chat" }, { name: "component:api" }, { name: "status:partial-outage" }],
  body: "We are investigating a problem with **Live Chat**.",
  created_at: "2026-12-03T10:00:00Z",
  closed_at: null,
  ...over,
});
const comment = (login, body, created_at) => ({ user: { login }, body, created_at });

test("the allowlist ignores comments and case", () => {
  assert.deepEqual(allowlist, ["gppinheiro", "lucas-couto"]);
});

test("only incident-labelled issues from listed authors count", () => {
  assert.ok(buildIncident(issue(), [], allowlist));
  assert.ok(buildIncident(issue({ user: { login: "GPPinheiro" } }), [], allowlist));
  assert.equal(buildIncident(issue({ user: { login: "outsider" } }), [], allowlist), null);
  assert.equal(buildIncident(issue({ labels: [{ name: "status" }, { name: "component:api" }] }), [], allowlist), null);
  assert.equal(buildIncident(issue({ pull_request: {} }), [], allowlist), null);
  assert.equal(buildIncident(issue({ user: null }), [], allowlist), null);
});

test("labels give components in page order and the declared state", () => {
  const incident = buildIncident(issue(), [], allowlist);
  assert.deepEqual(incident.components, ["api", "live-chat"]);
  assert.equal(incident.status, "partial_outage");
  const noStatus = buildIncident(issue({ labels: ["incident", "component:dashboard"] }), [], allowlist);
  assert.equal(noStatus.status, null);
  assert.deepEqual(noStatus.components, ["dashboard"]);
});

test("the first word of an update sets the stage", () => {
  assert.deepEqual(parseUpdate("Identified: a bad deploy."), { stage: "identified", text: "A bad deploy." });
  assert.deepEqual(parseUpdate("monitoring - fix is out"), { stage: "monitoring", text: "Fix is out" });
  assert.deepEqual(parseUpdate("**Resolved** All good."), { stage: "resolved", text: "All good." });
  assert.deepEqual(parseUpdate("Resolved"), { stage: "resolved", text: "" });
  assert.deepEqual(parseUpdate("We are still looking. Identified soon?"), {
    stage: null,
    text: "We are still looking. Identified soon?",
  });
  assert.deepEqual(parseUpdate("Resolvedness is near"), { stage: null, text: "Resolvedness is near" });
});

test("updates: body first as Investigating, comments by listed logins only, newest first", () => {
  const incident = buildIncident(
    issue(),
    [
      comment("lucas-couto", "Monitoring. Fix deployed.", "2026-12-03T11:00:00Z"),
      comment("outsider", "Resolved! (not really)", "2026-12-03T11:30:00Z"),
      comment("gppinheiro", "Identified: the Claude provider.", "2026-12-03T10:30:00Z"),
      comment("gppinheiro", "Still watching error rates.", "2026-12-03T11:15:00Z"),
    ],
    allowlist,
  );
  assert.equal(incident.stage, "monitoring");
  assert.equal(incident.updated_at, "2026-12-03T11:15:00Z");
  assert.deepEqual(
    incident.updates.map((u) => [u.stage, u.at]),
    [
      ["monitoring", "2026-12-03T11:15:00Z"],
      ["monitoring", "2026-12-03T11:00:00Z"],
      ["identified", "2026-12-03T10:30:00Z"],
      ["investigating", "2026-12-03T10:00:00Z"],
    ],
  );
  assert.equal(incident.open, true);
});

test("a closed issue or a Resolved update is past, newest first", () => {
  const resolved = { issue: issue({ number: 1 }), comments: [comment("gppinheiro", "Resolved.", "2026-12-01T10:00:00Z")] };
  const closed = { issue: issue({ number: 2, state: "closed", closed_at: "2026-12-02T09:00:00Z" }), comments: [] };
  const ongoing = { issue: issue({ number: 3 }), comments: [] };
  const upptime = { issue: issue({ number: 4, labels: ["status"], user: { login: "upptime-bot" } }), comments: [] };
  const { ongoing: now, past } = collectIncidents([resolved, closed, ongoing, upptime], allowlist);
  assert.deepEqual(now.map((i) => i.id), [3]);
  assert.deepEqual(past.map((i) => i.id), [2, 1]);
  const declared = declaredByComponent(now);
  assert.deepEqual(declared["live-chat"], ["partial_outage"]);
  assert.deepEqual(declared.dashboard, []);
});
