import assert from "node:assert/strict";
import { test } from "node:test";
import { nextChecks, outcomeOf, sseState, withRetries } from "./probe.mjs";

test("retries twice, after 2 s and 10 s", async () => {
  const waits = [];
  let calls = 0;
  const run = await withRetries(
    async () => {
      calls++;
      if (calls < 3) throw new Error("boom");
    },
    undefined,
    async (ms) => waits.push(ms),
  );
  assert.deepEqual(waits, [2000, 10000]);
  assert.equal(run.ok, true);
  assert.equal(run.attempts, 3);
  const failed = await withRetries(async () => { throw new Error("x"); }, undefined, async () => {});
  assert.equal(failed.ok, false);
  assert.equal(failed.attempts, 3);
  assert.equal(failed.error, "network");
});

test("a retried or slow turn is degraded", () => {
  assert.equal(outcomeOf({ ok: true, attempts: 1, ms: 3000 }, { turn: true }), "pass");
  assert.equal(outcomeOf({ ok: true, attempts: 2, ms: 3000 }, { turn: true }), "degraded");
  assert.equal(outcomeOf({ ok: true, attempts: 1, ms: 10_001 }, { turn: true }), "degraded");
  assert.equal(outcomeOf({ ok: true, attempts: 2, ms: 3000 }), "pass");
  assert.equal(outcomeOf({ ok: false, attempts: 3 }, { turn: true }), "fail");
});

test("an outcome is held only after 2 consecutive runs", () => {
  const run = (outcome) => ({ x: { outcome, attempts: 1, ms: 1, error: null } });
  const r1 = nextChecks(run("pass"), null, "T1");
  assert.equal(r1.checks.x.held, null);
  const r2 = nextChecks(run("pass"), r1, "T2");
  assert.deepEqual(r2.checks.x.held, { outcome: "pass", since: "T1" });
  const r3 = nextChecks(run("fail"), r2, "T3");
  assert.deepEqual(r3.checks.x.held, { outcome: "pass", since: "T1" });
  const r4 = nextChecks(run("pass"), r3, "T4");
  assert.deepEqual(r4.checks.x.held, { outcome: "pass", since: "T1" });
  const r5 = nextChecks(run("fail"), r4, "T5");
  const r6 = nextChecks(run("fail"), r5, "T6");
  assert.deepEqual(r6.checks.x.held, { outcome: "fail", since: "T5" });
});

test("the stream passes with a delta and event: done", () => {
  assert.deepEqual(sseState("event: delta\ndata: {}\n\nevent: done\ndata: {}\n\n"), { delta: true, done: true });
  assert.deepEqual(sseState("event: done\ndata: {}\n\n"), { delta: false, done: true });
  assert.deepEqual(sseState("event: delta\ndata: {}\n\n"), { delta: true, done: false });
});
