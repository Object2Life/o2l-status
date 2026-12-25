import assert from "node:assert/strict";
import { test } from "node:test";
import { DAYS, dayBars, uptimePercent } from "../src/days.mjs";

const now = "2026-12-03T14:00:00Z";

test("90 days, oldest first, ending today", () => {
  const bars = dayBars({ now, start: "2026-01-01T00:00:00Z" });
  assert.equal(bars.length, DAYS);
  assert.equal(bars.at(-1).date, "2026-12-03");
  assert.equal(bars[0].date, "2026-09-05");
});

test("no day before monitoring started is painted", () => {
  const bars = dayBars({ now, start: "2026-12-02T20:18:31Z", dailyMinutesDown: { "2026-11-30": 120, "2026-12-02": 1 } });
  const painted = bars.filter((b) => b.state !== "no_data");
  assert.deepEqual(painted.map((b) => b.date), ["2026-12-02", "2026-12-03"]);
  assert.ok(bars.slice(0, -2).every((b) => b.state === "no_data" && b.minutesMeasured === 0));
  assert.equal(bars.find((b) => b.date === "2026-11-30").state, "no_data");
  assert.equal(bars.at(-2).state, "degraded_performance");
  assert.equal(bars.at(-1).state, "operational");
});

test("unknown start paints nothing", () => {
  assert.ok(dayBars({ now, start: null }).every((b) => b.state === "no_data"));
  assert.equal(uptimePercent(dayBars({ now, start: null })), null);
});

test("a start later today leaves today unpainted until it begins", () => {
  const bars = dayBars({ now, start: "2026-12-03T15:00:00Z" });
  assert.ok(bars.every((b) => b.state === "no_data"));
});

test("uptime is minutes down over minutes measured", () => {
  // Measured: 2026-12-02 from 20:00 (240 min) + 2026-12-03 to 14:00 (840 min) = 1080 min.
  const bars = dayBars({ now, start: "2026-12-02T20:00:00Z", dailyMinutesDown: { "2026-12-02": 54 } });
  assert.equal(uptimePercent(bars), 95);
  const clean = dayBars({ now, start: "2026-12-02T20:00:00Z" });
  assert.equal(uptimePercent(clean), 100);
});

test("any downtime never reads 100.00%", () => {
  const bars = dayBars({ now, start: "2026-01-01T00:00:00Z", dailyMinutesDown: { "2026-11-01": 1 } });
  assert.ok(uptimePercent(bars) < 100);
  assert.equal(uptimePercent(bars), 99.99);
});
