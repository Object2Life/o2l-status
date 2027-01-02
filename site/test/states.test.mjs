import assert from "node:assert/strict";
import { test } from "node:test";
import {
  dayState,
  displayedState,
  fromStatusLabel,
  fromUpptime,
  overallState,
  worst,
} from "../src/states.mjs";
import { componentLight, heldUpptimeStatus, probeOutcomes } from "../src/light.mjs";

test("worst wins, in severity order", () => {
  assert.equal(worst("operational", "under_maintenance"), "under_maintenance");
  assert.equal(worst("under_maintenance", "degraded_performance"), "degraded_performance");
  assert.equal(worst("partial_outage", "degraded_performance"), "partial_outage");
  assert.equal(worst("major_outage", "partial_outage", "operational"), "major_outage");
  assert.equal(worst(null, "unknown", undefined), null);
  assert.equal(worst([["operational"], "partial_outage"]), "partial_outage");
});

test("Upptime's words map to states", () => {
  assert.equal(fromUpptime("up"), "operational");
  assert.equal(fromUpptime("degraded"), "degraded_performance");
  assert.equal(fromUpptime("down"), "major_outage");
  assert.equal(fromUpptime("anything else"), "major_outage");
});

test("status labels map to states", () => {
  assert.equal(fromStatusLabel("status:degraded-performance"), "degraded_performance");
  assert.equal(fromStatusLabel("status:partial-outage"), "partial_outage");
  assert.equal(fromStatusLabel("status:major-outage"), "major_outage");
  assert.equal(fromStatusLabel("status:under-maintenance"), "under_maintenance");
  assert.equal(fromStatusLabel("status:operational"), null);
  assert.equal(fromStatusLabel("status:bogus"), null);
  assert.equal(fromStatusLabel("component:api"), null);
});

test("an incident can make a component look worse, never better", () => {
  assert.equal(displayedState("operational", ["partial_outage"]), "partial_outage");
  assert.equal(displayedState("major_outage", ["degraded_performance"]), "major_outage");
  assert.equal(displayedState("major_outage", ["under_maintenance"]), "major_outage");
  assert.equal(displayedState("operational", ["under_maintenance"]), "under_maintenance");
  assert.equal(displayedState("degraded_performance", []), "degraded_performance");
  assert.equal(displayedState(null, []), "operational");
});

test("overall is the worst component", () => {
  assert.equal(overallState(["operational", "operational"]), "operational");
  assert.equal(overallState(["operational", "partial_outage", "degraded_performance"]), "partial_outage");
});

test("day state from minutes down", () => {
  assert.equal(dayState(0), "operational");
  assert.equal(dayState(undefined), "operational");
  assert.equal(dayState(1), "degraded_performance");
  assert.equal(dayState(9), "degraded_performance");
  assert.equal(dayState(10), "partial_outage");
  assert.equal(dayState(59), "partial_outage");
  assert.equal(dayState(60), "major_outage");
  assert.equal(dayState(1440), "major_outage");
});

const at = (hhmm) => `2026-12-03T${hhmm}:00Z`;

test("an Upptime change shows only after a second run sees it", () => {
  const transitions = [
    { at: at("10:00"), status: "up" },
    { at: at("12:00"), status: "down" },
  ];
  // Only the run that committed "down" (started 11:59:50) has run since.
  const runs = [at("11:50"), at("11:55"), "2026-12-03T11:59:50Z"];
  assert.equal(heldUpptimeStatus(transitions, runs).status, "up");
  // A second run starts after the commit and sees it too.
  const held = heldUpptimeStatus(transitions, [...runs, at("12:05")]);
  assert.equal(held.status, "down");
  assert.equal(held.badSince, "2026-12-03T12:00:00.000Z");
});

test("a one-run flap never shows", () => {
  const transitions = [
    { at: at("10:00"), status: "up" },
    { at: at("12:00"), status: "down" },
    { at: at("12:05"), status: "up" },
  ];
  // Runs at 11:59 (committed down) and 12:04 (committed up): down was seen by one run only.
  const runs = [at("10:30"), at("11:59"), at("12:04")];
  assert.deepEqual(heldUpptimeStatus(transitions, runs), {
    status: "up",
    since: "2026-12-03T10:00:00.000Z",
    badSince: null,
  });
});

test("the detection time is the start of the whole bad streak", () => {
  const transitions = [
    { at: at("10:00"), status: "up" },
    { at: at("11:00"), status: "degraded" },
    { at: at("11:30"), status: "down" },
  ];
  const runs = [at("10:30"), at("11:05"), at("11:10"), at("11:29"), at("11:35")];
  const held = heldUpptimeStatus(transitions, runs);
  assert.equal(held.status, "down");
  assert.equal(held.badSince, "2026-12-03T11:00:00.000Z");
});

test("without the run list a change holds after 8 minutes", () => {
  const transitions = [
    { at: at("10:00"), status: "up" },
    { at: at("12:00"), status: "down" },
  ];
  assert.equal(heldUpptimeStatus(transitions, null, at("12:05")).status, "up");
  assert.equal(heldUpptimeStatus(transitions, null, at("12:09")).status, "down");
});

test("a probe result older than 45 minutes is unknown, never green or red", () => {
  const result = {
    checked_at: at("12:00"),
    checks: {
      qr_redirect: { held: { outcome: "fail", since: at("11:30") } },
      dashboard_asset: { held: { outcome: "pass", since: at("09:00") } },
    },
  };
  assert.equal(probeOutcomes(result, at("12:44")).qr_redirect.outcome, "fail");
  const stale = probeOutcomes(result, at("12:46"));
  assert.equal(stale.qr_redirect.outcome, "unknown");
  assert.equal(stale.dashboard_asset.outcome, "unknown");
  // An unknown probe leaves the component to Upptime alone.
  const up = { status: "up", since: at("09:00"), badSince: null };
  assert.equal(componentLight("api", up, stale).state, "operational");
  assert.equal(componentLight("api", up, probeOutcomes(result, at("12:10"))).state, "major_outage");
  assert.equal(componentLight("api", up, probeOutcomes(result, at("12:10"))).detectedAt, "2026-12-03T11:30:00.000Z");
});

test("the extra checks make Dashboard and API a major outage", () => {
  const up = { status: "up", since: at("09:00"), badSince: null };
  const fail = { outcome: "fail", since: at("11:00") };
  assert.equal(componentLight("dashboard", up, { dashboard_asset: fail }).state, "major_outage");
  assert.equal(componentLight("dashboard", up, { qr_redirect: fail }).state, "operational");
  assert.equal(componentLight("knowledge-base-ingestion", { status: "degraded", badSince: at("11:00") }).state, "degraded_performance");
  assert.equal(componentLight("dashboard", up, {}).detectedAt, null);
});
