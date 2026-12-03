// The page (English, as rendered without JavaScript) and status.json.
// Every piece of the page's own text carries data-i18n so static/app.js can re-render it in
// pt-PT. Incident text comes from GitHub: it is escaped, never translated, and marked lang="en".

import { t } from "./i18n.mjs";

export const ISSUES_URL = "https://github.com/Object2Life/o2l-status/issues?q=label%3Aincident";

export function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

// A small, safe subset of Markdown for incident text: paragraphs, line breaks, **bold**,
// *italic* / _italic_ and `code`. The text is escaped first, so no HTML from an issue survives.
export function renderIncidentText(text) {
  const paragraphs = String(text ?? "").trim().split(/\n{2,}/).filter((p) => p.trim());
  return paragraphs
    .map((p) => {
      const html = escapeHtml(p.trim())
        .replace(/`([^`\n]+)`/g, "<code>$1</code>")
        .replace(/\*\*([^*\n]+)\*\*/g, "<strong>$1</strong>")
        .replace(/(^|[\s(])[*_]([^*_\n]+)[*_](?=[\s).,;:!?]|$)/g, "$1<em>$2</em>")
        .replace(/\n/g, "<br>");
      return `<p>${html}</p>`;
    })
    .join("");
}

const attr = (params) => escapeHtml(JSON.stringify(params));

// <tag data-i18n="key" data-p="{...}">English</tag>
function msg(tag, key, params = {}, extra = "") {
  const p = Object.keys(params).length ? ` data-p="${attr(params)}"` : "";
  return `<${tag} data-i18n="${key}"${p}${extra}>${escapeHtml(t("en", key, params))}</${tag}>`;
}

const ICONS = {
  operational: '<circle cx="12" cy="12" r="10"/><path d="m7.5 12.5 3 3 6-6.5"/>',
  under_maintenance: '<circle cx="12" cy="12" r="10"/><path d="M12 7v5l3 2"/>',
  degraded_performance: '<path d="M10.3 3.9 2.5 17.6A2 2 0 0 0 4.2 20.6h15.6a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z"/><path d="M12 9v4M12 16.5v.5"/>',
  partial_outage: '<circle cx="12" cy="12" r="10"/><path d="M12 2a10 10 0 0 1 0 20Z" fill="currentColor"/>',
  major_outage: '<circle cx="12" cy="12" r="10"/><path d="m8.5 8.5 7 7m0-7-7 7"/>',
};

function icon(state, size = 20) {
  return `<svg class="icon s-${state}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${ICONS[state] ?? ""}</svg>`;
}

function stateLabel(state) {
  return `<span class="state s-${state}">${icon(state, 18)}${msg("span", "state_name", { state })}</span>`;
}

function time(iso, key, params = {}) {
  return msg("time", key, { at: iso, ...params }, ` datetime="${escapeHtml(iso)}"`);
}

function dayBar(component) {
  const items = component.days
    .map((d) => {
      const label = escapeHtml(t("en", "day", { date: d.date, state: d.state }));
      return `<li class="day s-${d.state}" data-d="${d.date}" data-s="${d.state}" title="${label}"><span class="sr">${label}</span></li>`;
    })
    .join("");
  return `<ol class="days" data-i18n="history_label" data-i18n-attr="aria-label" data-p="${attr({ name: component.name })}" aria-label="${escapeHtml(t("en", "history_label", { name: component.name }))}">${items}</ol>
<div class="days-legend">${msg("span", "days_ago")}<span class="uptime">${msg("span", "uptime", { value: component.uptime })}</span>${msg("span", "today")}</div>`;
}

function componentRow(c, generatedAt) {
  const note = c.unacknowledged
    ? `<p class="detected">${msg("span", "detected", { at: c.detectedAt, now: generatedAt })}</p>`
    : "";
  return `<li class="component" id="component-${c.id}">
<div class="component-head"><h3>${escapeHtml(c.name)}</h3>${stateLabel(c.state)}</div>
${note}
${dayBar(c)}
</li>`;
}

function updateItem(u) {
  return `<li class="update">
<div class="update-meta">${msg("strong", "stage", { stage: u.stage })}${time(u.at, "datetime_only")}</div>
<div class="update-text" lang="en">${renderIncidentText(u.text) || ""}</div>
</li>`;
}

function incidentCard(incident, names, ongoing) {
  const affected = incident.components.map((id) => escapeHtml(names[id] ?? id)).join(", ");
  const statusPart = ongoing && incident.status ? stateLabel(incident.status) : "";
  return `<article class="incident${ongoing ? " ongoing" : ""}">
<header class="incident-head">
<h3 lang="en"><a href="${escapeHtml(incident.url)}">${escapeHtml(incident.title)}</a></h3>
<div class="incident-meta">${msg("span", "stage", { stage: incident.stage }, ` class="chip stage-${incident.stage}"`)}${statusPart}</div>
${affected ? `<p class="affects">${msg("span", "affects")}: <span>${affected}</span></p>` : ""}
<p class="last-update">${time(incident.updated_at, "last_update")}</p>
</header>
<ol class="updates">${incident.updates.map(updateItem).join("")}</ol>
</article>`;
}

// model: { generatedAt, overall, components: [...], ongoing, past, brand: { logo, favicon, fonts } }
export function renderPage(model) {
  const names = Object.fromEntries(model.components.map((c) => [c.id, c.name]));
  const headline =
    model.overall === "operational"
      ? msg("h1", "headline_ok")
      : msg("h1", "headline_affected", { state: model.overall });
  const logo = model.brand.logo
    ? `<img class="logo" src="logo.png" alt="Object2Life" width="148" height="32">`
    : `<span class="wordmark">Object2Life</span>`;
  const ongoing = model.ongoing.length
    ? `<section class="section" aria-labelledby="ongoing-title">
${msg("h2", "ongoing", {}, ' id="ongoing-title"')}
${msg("p", "english_only", {}, ' class="english-only" hidden')}
${model.ongoing.map((i) => incidentCard(i, names, true)).join("\n")}
</section>`
    : "";
  const history = model.past.length
    ? model.past.map((i) => incidentCard(i, names, false)).join("\n")
    : msg("p", "no_history", {}, ' class="empty"');

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
${msg("title", "title")}
<meta name="description" content="Current status of Object2Life: Dashboard, API, Live Chat and Knowledge Base Ingestion.">
${model.brand.favicon ? '<link rel="icon" href="QR-O2L.svg" type="image/svg+xml">' : ""}
${model.brand.fonts ? '<link rel="stylesheet" href="fonts.css">' : ""}
<link rel="stylesheet" href="style.css">
<link rel="alternate" type="application/json" href="status.json">
<script type="module" src="app.js"></script>
</head>
<body>
<div class="page">
<header class="top">
<a class="brand" href="./">${logo}${msg("span", "status", {}, ' class="brand-status"')}</a>
<div class="lang" role="group" data-i18n="language" data-i18n-attr="aria-label" aria-label="Language" hidden>
<button type="button" data-locale="en" lang="en" aria-pressed="true">EN</button>
<button type="button" data-locale="pt-PT" lang="pt-PT" aria-pressed="false">PT</button>
</div>
</header>
<main>
<section class="overall s-${model.overall}" aria-live="polite">
${icon(model.overall, 32)}
<div>${headline}
<p class="generated">${time(model.generatedAt, "generated")}</p></div>
</section>
${ongoing}
<section class="section" aria-labelledby="components-title">
${msg("h2", "components", {}, ' id="components-title" class="sr"')}
<ul class="components">
${model.components.map((c) => componentRow(c, model.generatedAt)).join("\n")}
</ul>
</section>
<section class="section" aria-labelledby="history-title">
${msg("h2", "history", {}, ' id="history-title"')}
${history}
</section>
</main>
<footer class="foot">
<a href="${ISSUES_URL}">${msg("span", "all_incidents")}</a>
<a href="status.json">${msg("span", "machine")}</a>
</footer>
</div>
</body>
</html>
`;
}

export function renderStatusJson(model) {
  return {
    schema_version: 1,
    generated_at: model.generatedAt,
    overall: model.overall,
    components: model.components.map((c) => ({ id: c.id, name: c.name, status: c.state })),
    active_incidents: model.ongoing.map((i) => ({
      id: i.id,
      title: i.title,
      status: i.status,
      components: i.components,
      stage: i.stage,
      updated_at: new Date(i.updated_at).toISOString().replace(/\.\d{3}Z$/, "Z"),
      url: i.url,
    })),
  };
}
