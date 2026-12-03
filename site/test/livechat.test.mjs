import assert from "node:assert/strict";
import { test } from "node:test";
import { componentLight, liveChatRollUp } from "../src/light.mjs";

const pass = { config: "pass", gemini: "pass", claude: "pass", widget: "pass" };

test("all checks pass -> operational", () => {
  assert.equal(liveChatRollUp(pass), "operational");
});

test("config endpoint or Gemini turn fails -> major", () => {
  assert.equal(liveChatRollUp({ ...pass, config: "fail" }), "major_outage");
  assert.equal(liveChatRollUp({ ...pass, gemini: "fail" }), "major_outage");
  assert.equal(liveChatRollUp({ ...pass, gemini: "fail", claude: "fail", widget: "fail" }), "major_outage");
});

test("Claude turn fails -> partial", () => {
  assert.equal(liveChatRollUp({ ...pass, claude: "fail" }), "partial_outage");
  assert.equal(liveChatRollUp({ ...pass, claude: "fail", gemini: "degraded" }), "partial_outage");
});

test("widget.js fails while the turns pass -> partial", () => {
  assert.equal(liveChatRollUp({ ...pass, widget: "fail" }), "partial_outage");
});

test("a slow or retried turn -> degraded", () => {
  assert.equal(liveChatRollUp({ ...pass, gemini: "degraded" }), "degraded_performance");
  assert.equal(liveChatRollUp({ ...pass, claude: "degraded" }), "degraded_performance");
  assert.equal(liveChatRollUp({ ...pass, widget: "degraded" }), "degraded_performance");
});

test("unknown checks contribute nothing", () => {
  assert.equal(liveChatRollUp({ widget: "pass", config: "unknown", gemini: "unknown", claude: "unknown" }), "operational");
  assert.equal(liveChatRollUp({ widget: "fail", config: "unknown" }), "partial_outage");
  assert.equal(liveChatRollUp({}), null);
});

test("the Live Chat component uses the roll-up with Upptime's widget.js check", () => {
  const up = { status: "up", since: "2026-12-03T09:00:00Z", badSince: null };
  const down = { status: "down", since: "2026-12-03T11:00:00Z", badSince: "2026-12-03T11:00:00Z" };
  const probe = (gemini, claude) => ({
    agent_config: { outcome: "pass", since: "2026-12-03T09:00:00Z" },
    turn_gemini: { outcome: gemini, since: "2026-12-03T10:45:00Z" },
    turn_claude: { outcome: claude, since: "2026-12-03T10:45:00Z" },
  });
  assert.equal(componentLight("live-chat", down, probe("pass", "pass")).state, "partial_outage");
  assert.equal(componentLight("live-chat", up, probe("pass", "fail")).state, "partial_outage");
  assert.equal(componentLight("live-chat", up, probe("fail", "pass")).state, "major_outage");
  assert.equal(componentLight("live-chat", up, probe("fail", "pass")).detectedAt, "2026-12-03T10:45:00.000Z");
  assert.equal(componentLight("live-chat", down, probe("degraded", "pass")).detectedAt, "2026-12-03T10:45:00.000Z");
});
