// The 90-day history bar of one component, from Upptime's daily minutes down.
// A day before monitoring started is "no_data": never painted, never green.

import { dayState } from "./states.mjs";

export const DAYS = 90;
const DAY_MS = 86_400_000;

export function utcDate(date) {
  return new Date(date).toISOString().slice(0, 10);
}

// now: the build time. start: when monitoring of the component started (null = unknown, so
// every day is no data). dailyMinutesDown: { "YYYY-MM-DD": minutes }.
// Returns DAYS entries, oldest first: { date, state, minutesDown, minutesMeasured }.
export function dayBars({ now, start, dailyMinutesDown = {}, days = DAYS }) {
  const nowMs = new Date(now).getTime();
  const startMs = start ? new Date(start).getTime() : NaN;
  const todayMs = Date.parse(`${utcDate(nowMs)}T00:00:00Z`);
  const bars = [];
  for (let i = days - 1; i >= 0; i--) {
    const dayStart = todayMs - i * DAY_MS;
    const dayEnd = Math.min(dayStart + DAY_MS, nowMs);
    const date = utcDate(dayStart);
    if (Number.isNaN(startMs) || startMs >= dayEnd) {
      bars.push({ date, state: "no_data", minutesDown: 0, minutesMeasured: 0 });
      continue;
    }
    const measured = Math.max(0, (dayEnd - Math.max(dayStart, startMs)) / 60_000);
    const down = Math.min(Number(dailyMinutesDown[date]) || 0, Math.ceil(measured));
    bars.push({ date, state: dayState(down), minutesDown: down, minutesMeasured: measured });
  }
  return bars;
}

// Minutes down over minutes measured across the bars. Degraded is not counted as down
// (Upptime's minutes down already leave it out). Rounded down to 2 decimals so a day with any
// downtime never reads 100.00%. null when nothing was measured.
export function uptimePercent(bars) {
  const measured = bars.reduce((sum, b) => sum + b.minutesMeasured, 0);
  if (measured <= 0) return null;
  const down = bars.reduce((sum, b) => sum + b.minutesDown, 0);
  const pct = (1 - Math.min(down, measured) / measured) * 100;
  return Math.floor(pct * 100 + 1e-9) / 100;
}
