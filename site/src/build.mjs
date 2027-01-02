// Builds the status page into a folder (default _site/): index.html, status.json and the static
// files. Run from the repository root with full git history:
//
//   node site/src/build.mjs [--out _site] [--now ISO] [--fixtures file.json] [--offline]
//
// GITHUB_TOKEN (read-only is enough) and GITHUB_REPOSITORY are read from the environment.
// --fixtures reads incidents and Upptime runs from a file instead of the API (local review);
// --offline uses no incidents and no run list.

import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { dayBars, uptimePercent } from "./days.mjs";
import { collectIncidents, declaredByComponent, readAllowlist } from "./incidents.mjs";
import { componentLight, heldUpptimeStatus, probeOutcomes } from "./light.mjs";
import { renderPage, renderStatusJson } from "./render.mjs";
import { dailyMinutesDown, incidentIssues, readJson, upptimeHistory, upptimeRuns } from "./sources.mjs";
import { COMPONENTS, displayedState, overallState } from "./states.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const staticDir = join(here, "..", "static");

const WEIGHTS = [
  [/hairline|thin/i, 100],
  [/extra-?light|ultra-?light/i, 200],
  [/light/i, 300],
  [/medium/i, 500],
  [/semi-?bold|demi-?bold/i, 600],
  [/extra-?bold|ultra-?bold/i, 800],
  [/black|heavy/i, 900],
  [/bold/i, 700],
];
const FAMILIES = { "techead-typeface": "Techead", "lenia-sans": "Lenia Sans" };
const FORMATS = { woff2: "woff2", woff: "woff", ttf: "truetype", otf: "opentype" };

// @font-face rules for the self-hosted fonts copied into static/fonts/<family folder>/.
function fontFaces() {
  const rules = [];
  for (const [folder, family] of Object.entries(FAMILIES)) {
    const dir = join(staticDir, "fonts", folder);
    if (!existsSync(dir)) continue;
    const files = readdirSync(dir).filter((f) => FORMATS[f.split(".").pop().toLowerCase()]);
    const byFace = new Map();
    for (const file of files) {
      const stem = file.replace(/\.[^.]+$/, "");
      const weight = WEIGHTS.find(([re]) => re.test(stem))?.[1] ?? 400;
      const style = /italic|oblique/i.test(stem) ? "italic" : "normal";
      const key = `${weight}-${style}`;
      if (!byFace.has(key)) byFace.set(key, { weight, style, srcs: [] });
      const ext = file.split(".").pop().toLowerCase();
      byFace.get(key).srcs.push({ url: `fonts/${folder}/${encodeURIComponent(file)}`, format: FORMATS[ext], rank: Object.keys(FORMATS).indexOf(ext) });
    }
    for (const face of byFace.values()) {
      const src = face.srcs.sort((a, b) => a.rank - b.rank).map((s) => `url("${s.url}") format("${s.format}")`).join(", ");
      rules.push(`@font-face{font-family:"${family}";src:${src};font-weight:${face.weight};font-style:${face.style};font-display:swap}`);
    }
  }
  return rules.join("\n");
}

function walk(dir) {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    return statSync(full).isDirectory() ? walk(full) : [full];
  });
}

async function main() {
  const { values } = parseArgs({
    options: {
      out: { type: "string", default: "_site" },
      now: { type: "string" },
      fixtures: { type: "string" },
      offline: { type: "boolean", default: false },
    },
  });
  const now = values.now ? new Date(values.now) : new Date();
  const repo = process.env.GITHUB_REPOSITORY || "Object2Life/o2l-status";
  const token = process.env.GITHUB_TOKEN || process.env.GH_TOKEN || "";

  let issues = [];
  let runs = null;
  if (values.fixtures) {
    const fixtures = JSON.parse(readFileSync(values.fixtures, "utf8"));
    issues = fixtures.issues ?? [];
    runs = fixtures.runs ?? null;
  } else if (!values.offline) {
    // Without the incidents the page could look better than a person declared: fail the build
    // and keep the last deploy rather than publish that.
    issues = await incidentIssues(repo, token);
    try {
      runs = await upptimeRuns(repo, token);
    } catch (error) {
      console.warn(`Upptime runs unavailable (${error.message}); a change holds after 8 minutes instead.`);
    }
  }

  const allowlist = readAllowlist(readFileSync("incident_authors.txt", "utf8"));
  const { ongoing, past } = collectIncidents(issues, allowlist);
  const declared = declaredByComponent(ongoing);
  const probe = probeOutcomes(readJson("probe/result.json"), now);
  const minutesDown = dailyMinutesDown();

  const components = COMPONENTS.map(({ id, name }) => {
    const history = upptimeHistory(id);
    const upptime = heldUpptimeStatus(history.transitions, runs, now);
    const light = componentLight(id, upptime, probe);
    const state = displayedState(light.state, declared[id]);
    const days = dayBars({ now, start: history.start, dailyMinutesDown: minutesDown[id] ?? {} });
    const listed = ongoing.some((incident) => incident.components.includes(id));
    return {
      id,
      name,
      state,
      days,
      uptime: uptimePercent(days),
      detectedAt: light.detectedAt,
      unacknowledged: state !== "operational" && !listed && Boolean(light.detectedAt),
    };
  });

  const model = {
    generatedAt: now.toISOString().replace(/\.\d{3}Z$/, "Z"),
    overall: overallState(components.map((c) => c.state)),
    components,
    ongoing,
    past,
    brand: {
      logo: existsSync(join(staticDir, "logo.png")),
      favicon: existsSync(join(staticDir, "QR-O2L.svg")),
      fonts: false,
    },
  };

  rmSync(values.out, { recursive: true, force: true });
  mkdirSync(values.out, { recursive: true });
  for (const file of walk(staticDir)) {
    const target = join(values.out, relative(staticDir, file));
    mkdirSync(dirname(target), { recursive: true });
    cpSync(file, target);
  }
  cpSync(join(here, "i18n.mjs"), join(values.out, "i18n.mjs"));
  const faces = fontFaces();
  if (faces) {
    writeFileSync(join(values.out, "fonts.css"), `${faces}\n`);
    model.brand.fonts = true;
  }
  writeFileSync(join(values.out, "index.html"), renderPage(model));
  writeFileSync(join(values.out, "status.json"), `${JSON.stringify(renderStatusJson(model), null, 2)}\n`);
  writeFileSync(join(values.out, ".nojekyll"), "");
  console.log(
    `Built ${values.out}: overall ${model.overall}; ` +
      components.map((c) => `${c.id}=${c.state}`).join(", ") +
      `; ${ongoing.length} ongoing, ${past.length} past incident(s).`,
  );
}

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
