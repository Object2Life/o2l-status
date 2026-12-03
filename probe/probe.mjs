// The checks Upptime cannot express (status/README.md, "Probes"), run every 15 minutes by
// .github/workflows/status-probe.yml. Writes probe/result.json, which the site build reads.
//
//   dashboard_asset  the dashboard's first hashed /assets/*.js answers 200
//   qr_redirect      qr.o2l.ai/<SYSTEM_TENANT_QR_CODE> answers 307 to app.o2l.ai/agents/...
//   agent_config     GET /api/v1/public/agents/{id}/config answers isActive: true (both probe agents)
//   turn_gemini      one synthetic chat turn on PROBE_AGENT_GEMINI_ID reaches a delta and `event: done`
//   turn_claude      the same on PROBE_AGENT_CLAUDE_ID
//
// Each request has a 10 s timeout; a failed check is retried twice in the run, after 2 s and
// 10 s. A turn that passes but needed a retry or took longer than 10 s is "degraded".
// A new outcome must hold for 2 consecutive runs before it becomes the "held" outcome the page
// uses. The result file is public: it holds outcomes and error categories only, never the
// agent ids, the QR code, URLs built from them or response bodies.

import { randomUUID } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

export const RESULT_FILE = "probe/result.json";
export const TIMEOUT_MS = 10_000;
export const RETRY_DELAYS_MS = [2_000, 10_000];
export const TURN_DEGRADED_MS = 10_000;
const STREAM_CAP_MS = 60_000;
const APP = "https://app.o2l.ai";
const UA = "o2l-status-probe (+https://status.o2l.ai)";

class CheckError extends Error {}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// One attempt plus the retries. Returns { ok, attempts, ms, error }.
export async function withRetries(attempt, delays = RETRY_DELAYS_MS, wait = sleep) {
  let error = null;
  for (let i = 0; i <= delays.length; i++) {
    if (i > 0) await wait(delays[i - 1]);
    const started = Date.now();
    try {
      await attempt();
      return { ok: true, attempts: i + 1, ms: Date.now() - started, error: null };
    } catch (e) {
      error = e instanceof CheckError ? e.message : e?.name === "TimeoutError" || e?.name === "AbortError" ? "timeout" : "network";
    }
  }
  return { ok: false, attempts: delays.length + 1, ms: null, error };
}

export function outcomeOf(run, { turn = false } = {}) {
  if (!run.ok) return "fail";
  if (turn && (run.attempts > 1 || run.ms > TURN_DEGRADED_MS)) return "degraded";
  return "pass";
}

// The 2-consecutive-runs rule. previous: the last result file (or null).
export function nextChecks(outcomes, previous, now) {
  const checks = {};
  for (const [name, { outcome, attempts, ms, error }] of Object.entries(outcomes)) {
    const before = previous?.checks?.[name];
    const same = before?.outcome === outcome;
    const rawSince = same ? before.raw_since ?? now : now;
    let held = before?.held ?? null;
    if (same && held?.outcome !== outcome) held = { outcome, since: rawSince };
    checks[name] = { outcome, attempts, ms, error, raw_since: rawSince, held };
  }
  return { checked_at: now, checks };
}

// The SSE stream passes when it has a delta and reaches `event: done`.
export function sseState(text) {
  return {
    delta: /^event:\s*delta\s*$/m.test(text) || /^data:.*"delta"/m.test(text),
    done: /^event:\s*done\s*$/m.test(text),
  };
}

async function get(url, init = {}) {
  return fetch(url, { ...init, headers: { "User-Agent": UA, ...init.headers }, signal: AbortSignal.timeout(TIMEOUT_MS) });
}

function expectStatus(response, status) {
  if (response.status !== status) throw new CheckError(`http ${response.status}`);
}

async function dashboardAsset() {
  const page = await get(`${APP}/`);
  expectStatus(page, 200);
  const html = await page.text();
  const match = /["'](\/assets\/[^"'?#]+\.js)["']/.exec(html);
  if (!match) throw new CheckError("no asset");
  const asset = await get(`${APP}${match[1]}`);
  expectStatus(asset, 200);
  if ((await asset.arrayBuffer()).byteLength === 0) throw new CheckError("empty asset");
}

async function qrRedirect(code) {
  const response = await get(`https://qr.o2l.ai/${encodeURIComponent(code)}`, { redirect: "manual" });
  expectStatus(response, 307);
  if (!/^https:\/\/app\.o2l\.ai\/agents\//.test(response.headers.get("location") ?? "")) throw new CheckError("bad redirect");
}

async function agentConfig(id) {
  const response = await get(`${APP}/api/v1/public/agents/${encodeURIComponent(id)}/config`, { headers: { Accept: "application/json" } });
  expectStatus(response, 200);
  let body;
  try {
    body = await response.json();
  } catch {
    throw new CheckError("bad json");
  }
  if (body?.isActive !== true) throw new CheckError("inactive");
}

async function chatTurn(id) {
  const controller = new AbortController();
  const cap = setTimeout(() => controller.abort(), STREAM_CAP_MS);
  let idle = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const response = await fetch(`${APP}/api/v1/public/agents/${encodeURIComponent(id)}/chat/stream`, {
      method: "POST",
      signal: controller.signal,
      headers: { "User-Agent": UA, "Content-Type": "application/json", Accept: "text/event-stream" },
      body: JSON.stringify({
        message: "This is an automated status check. Please reply with OK.",
        sessionId: randomUUID(),
        turnId: randomUUID(),
        browserLocale: "en",
        timezone: "UTC",
      }),
    });
    expectStatus(response, 200);
    const decoder = new TextDecoder();
    let text = "";
    for await (const chunk of response.body) {
      clearTimeout(idle);
      idle = setTimeout(() => controller.abort(), TIMEOUT_MS);
      text += decoder.decode(chunk, { stream: true });
      const state = sseState(text);
      if (state.done) {
        if (!state.delta) throw new CheckError("no delta");
        return;
      }
    }
    throw new CheckError(sseState(text).delta ? "no done" : "no delta");
  } catch (e) {
    if (e?.name === "AbortError") throw new CheckError("timeout");
    throw e;
  } finally {
    clearTimeout(cap);
    clearTimeout(idle);
  }
}

async function main() {
  const env = {
    gemini: process.env.PROBE_AGENT_GEMINI_ID,
    claude: process.env.PROBE_AGENT_CLAUDE_ID,
    qr: process.env.SYSTEM_TENANT_QR_CODE,
  };
  const missing = Object.entries({ PROBE_AGENT_GEMINI_ID: env.gemini, PROBE_AGENT_CLAUDE_ID: env.claude, SYSTEM_TENANT_QR_CODE: env.qr })
    .filter(([, v]) => !v)
    .map(([k]) => k);
  if (missing.length) throw new Error(`Missing secrets: ${missing.join(", ")}`);

  const [asset, qr, config, gemini, claude] = await Promise.all([
    withRetries(dashboardAsset),
    withRetries(() => qrRedirect(env.qr)),
    withRetries(async () => {
      await agentConfig(env.gemini);
      await agentConfig(env.claude);
    }),
    withRetries(() => chatTurn(env.gemini)),
    withRetries(() => chatTurn(env.claude)),
  ]);
  const outcomes = {
    dashboard_asset: { ...asset, outcome: outcomeOf(asset) },
    qr_redirect: { ...qr, outcome: outcomeOf(qr) },
    agent_config: { ...config, outcome: outcomeOf(config) },
    turn_gemini: { ...gemini, outcome: outcomeOf(gemini, { turn: true }) },
    turn_claude: { ...claude, outcome: outcomeOf(claude, { turn: true }) },
  };
  const previous = existsSync(RESULT_FILE) ? JSON.parse(readFileSync(RESULT_FILE, "utf8")) : null;
  const now = new Date().toISOString().replace(/\.\d{3}Z$/, "Z");
  const result = { schema_version: 1, ...nextChecks(outcomes, previous, now) };
  writeFileSync(RESULT_FILE, `${JSON.stringify(result, null, 2)}\n`);
  for (const [name, c] of Object.entries(result.checks)) {
    console.log(`${name}: ${c.outcome}${c.error ? ` (${c.error})` : ""}, ${c.attempts} attempt(s); held ${c.held?.outcome ?? "unknown"}`);
  }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(error.message);
    process.exit(1);
  });
}
