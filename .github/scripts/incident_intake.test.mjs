import assert from "node:assert/strict";
import { test } from "node:test";
import { parseIncidentForm, readAllowlist } from "./incident_intake.mjs";

const form = (components, status, update) =>
  `### Affected components\n\n${components}\n\n### Status\n\n${status}\n\n### First update\n\n${update}`;

test("a filled form gives the labels and the update as the body", () => {
  assert.deepEqual(
    parseIncidentForm(form("Dashboard, Live Chat", "Major Outage", "We are investigating **Live Chat**.\n\n### not a section")),
    {
      labels: ["incident", "component:dashboard", "component:live-chat", "status:major-outage"],
      body: "We are investigating **Live Chat**.\n\n### not a section",
    },
  );
});

test("CRLF bodies from mobile clients parse the same", () => {
  const parsed = parseIncidentForm(form("API", "Under Maintenance", "Text.").replace(/\n/g, "\r\n"));
  assert.deepEqual(parsed.labels, ["incident", "component:api", "status:under-maintenance"]);
});

test("an issue that is not the form is ignored", () => {
  assert.equal(parseIncidentForm("🟥 API (https://api.o2l.ai/health/ready) is down"), null);
  assert.equal(parseIncidentForm(null), null);
  assert.equal(parseIncidentForm("Intro\n" + form("API", "Major Outage", "x")), null);
});

test("an unfilled template or unknown value is refused", () => {
  assert.throws(() => parseIncidentForm(form("API", "Major Outage", "Some customers may see {symptom}.")), /placeholder/);
  assert.throws(() => parseIncidentForm(form("API", "Major Outage", "_No response_")), /empty/);
  assert.throws(() => parseIncidentForm(form("Billing", "Major Outage", "x")), /Unknown component/);
  assert.throws(() => parseIncidentForm(form("API", "Down", "x")), /Unknown status/);
  assert.throws(() => parseIncidentForm(form("_No response_", "Major Outage", "x")), /Unknown component/);
});

test("the allowlist skips comments and compares case-insensitively", () => {
  assert.deepEqual(readAllowlist("# who\nGPPinheiro\n\nlucas-couto # Lucas\n"), ["gppinheiro", "lucas-couto"]);
});
