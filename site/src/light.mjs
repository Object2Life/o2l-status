// The probe light: what the automated checks see, before any incident is applied.
//
// Two sources feed it:
//   - Upptime: one URL per component, 5-minutely, a commit to history/<slug>.yml on each change.
//   - Our probe (probe/probe.mjs): the checks Upptime cannot express, every 15 minutes.
// A change must hold for 2 consecutive runs of its source before it shows. The probe applies
// that rule itself when it writes probe/result.json; for Upptime it is applied here, from the
// transitions in git history and the start times of Upptime's completed runs.

import { fromUpptime, worst } from "./states.mjs";

export const PROBE_STALE_MS = 45 * 60 * 1000;

// Without the list of Upptime runs (API unavailable) a transition counts as held once it has
// stood for this long: two runs at the 5-minute schedule, with room for a late start.
export const FALLBACK_HOLD_MS = 8 * 60 * 1000;

// transitions: [{ at: Date|string, status: "up"|"degraded"|"down" }], oldest first, consecutive
// duplicates allowed. runs: start times of completed Upptime runs, or null when unknown.
// Returns { status, since, badSince } for the newest transition that held, or null.
//
// Each Upptime run commits at most one transition per site, so the run that committed transition
// i started before it, and the run that committed i+1 started after it. Transition i held for 2
// runs when another run started inside (t[i], t[i+1]) besides the one that committed t[i+1];
// for the newest transition, when any completed run started after it.
export function heldUpptimeStatus(transitions, runs, now = new Date()) {
  const t = dedupe(transitions);
  if (t.length === 0) return null;
  const nowMs = new Date(now).getTime();
  const runMs = runs ? runs.map((r) => new Date(r).getTime()).sort((a, b) => a - b) : null;

  for (let i = t.length - 1; i >= 0; i--) {
    const start = t[i].ms;
    const end = i + 1 < t.length ? t[i + 1].ms : Infinity;
    let held;
    if (runMs) {
      const between = runMs.filter((r) => r > start && r < end).length;
      held = between >= (i + 1 < t.length ? 2 : 1);
    } else {
      held = Math.min(end, nowMs) - start >= FALLBACK_HOLD_MS;
    }
    if (held) {
      let j = i;
      if (t[i].status !== "up") while (j > 0 && t[j - 1].status !== "up") j--;
      return {
        status: t[i].status,
        since: new Date(start).toISOString(),
        badSince: t[i].status === "up" ? null : new Date(t[j].ms).toISOString(),
      };
    }
  }
  // Nothing has held yet (monitoring just started): the first observation stands.
  return {
    status: t[0].status,
    since: new Date(t[0].ms).toISOString(),
    badSince: t[0].status === "up" ? null : new Date(t[0].ms).toISOString(),
  };
}

function dedupe(transitions) {
  const out = [];
  for (const tr of transitions ?? []) {
    const ms = new Date(tr.at).getTime();
    if (Number.isNaN(ms)) continue;
    if (out.length && out[out.length - 1].status === tr.status) continue;
    out.push({ ms, status: tr.status });
  }
  return out;
}

// probe/result.json -> { checkName: { outcome: "pass"|"degraded"|"fail"|"unknown", since } }.
// A result older than 45 minutes is unknown: never green, never red.
export function probeOutcomes(result, now = new Date()) {
  const out = {};
  const checkedMs = new Date(result?.checked_at ?? NaN).getTime();
  const stale = Number.isNaN(checkedMs) || new Date(now).getTime() - checkedMs > PROBE_STALE_MS;
  for (const [name, check] of Object.entries(result?.checks ?? {})) {
    const held = check?.held;
    out[name] =
      stale || !held || !["pass", "degraded", "fail"].includes(held.outcome)
        ? { outcome: "unknown", since: null }
        : { outcome: held.outcome, since: held.since ?? null };
  }
  return out;
}

// Live Chat roll-up, worst wins:
//   config endpoint or the Gemini turn fails -> major
//   the Claude turn fails                    -> partial
//   widget.js fails (while the turns pass)   -> partial
//   a turn slower than the threshold or retried, or widget.js slow -> degraded
// Inputs are outcomes: "pass" | "degraded" | "fail" | "unknown" (or missing). Unknown inputs
// contribute nothing. With nothing known the result is null.
export function liveChatRollUp({ config, gemini, claude, widget } = {}) {
  const known = [config, gemini, claude, widget].filter((o) => ["pass", "degraded", "fail"].includes(o));
  if (known.length === 0) return null;
  const parts = [];
  if (config === "fail" || gemini === "fail") parts.push("major_outage");
  if (claude === "fail") parts.push("partial_outage");
  if (widget === "fail") parts.push("partial_outage");
  if ([config, gemini, claude, widget].includes("degraded")) parts.push("degraded_performance");
  return worst(parts) ?? "operational";
}

export function upptimeOutcome(status) {
  if (status === "up") return "pass";
  if (status === "degraded") return "degraded";
  if (status == null) return "unknown";
  return "fail";
}

// One component's light and, when it is not operational, since when the checks have seen it.
// upptime: heldUpptimeStatus(...) for the component; probe: probeOutcomes(...).
export function componentLight(id, upptime, probe = {}) {
  const sinceOf = (...entries) => {
    const times = entries.filter(Boolean).map((t) => new Date(t).getTime()).filter((t) => !Number.isNaN(t));
    return times.length ? new Date(Math.min(...times)).toISOString() : null;
  };
  const up = upptime?.status ?? null;
  const upLight = up == null ? null : fromUpptime(up);
  const failing = (name) => (probe[name]?.outcome === "fail" ? "major_outage" : null);
  const badProbeSince = (...names) =>
    names.map((n) => probe[n]).filter((p) => p && p.outcome !== "pass" && p.outcome !== "unknown").map((p) => p.since);

  let state;
  let since;
  switch (id) {
    case "dashboard":
      state = worst(upLight, failing("dashboard_asset"));
      since = sinceOf(upptime?.badSince, ...badProbeSince("dashboard_asset"));
      break;
    case "api":
      state = worst(upLight, failing("qr_redirect"));
      since = sinceOf(upptime?.badSince, ...badProbeSince("qr_redirect"));
      break;
    case "live-chat":
      state = liveChatRollUp({
        config: probe.agent_config?.outcome,
        gemini: probe.turn_gemini?.outcome,
        claude: probe.turn_claude?.outcome,
        widget: upptimeOutcome(up),
      });
      since = sinceOf(upptime?.badSince, ...badProbeSince("agent_config", "turn_gemini", "turn_claude"));
      break;
    default:
      state = upLight;
      since = upptime?.badSince ?? null;
  }
  return { state, detectedAt: state && state !== "operational" ? since : null };
}
