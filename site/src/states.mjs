// The five component states and the rules that combine them (status/README.md, "States").
// Severity order, worst last: the worst state always wins.

export const STATES = [
  "operational",
  "under_maintenance",
  "degraded_performance",
  "partial_outage",
  "major_outage",
];

export const COMPONENTS = [
  { id: "dashboard", name: "Dashboard" },
  { id: "api", name: "API" },
  { id: "live-chat", name: "Live Chat" },
  { id: "knowledge-base-ingestion", name: "Knowledge Base Ingestion" },
];

export const COMPONENT_IDS = COMPONENTS.map((c) => c.id);

export function severity(state) {
  return STATES.indexOf(state);
}

// Worst of the known states. Unknown values (null, undefined, "unknown") never win and never
// count as operational: with no known state at all the result is null.
export function worst(...states) {
  let result = null;
  for (const state of states.flat()) {
    if (severity(state) < 0) continue;
    if (result === null || severity(state) > severity(result)) result = state;
  }
  return result;
}

// Upptime's word for a site: up, degraded, or anything else (down) = major outage.
export function fromUpptime(status) {
  if (status === "up") return "operational";
  if (status === "degraded") return "degraded_performance";
  return "major_outage";
}

// `status:partial-outage` -> partial_outage. Anything else -> null.
export function fromStatusLabel(label) {
  const match = /^status:(.+)$/.exec(label ?? "");
  if (!match) return null;
  const state = match[1].replace(/-/g, "_");
  return state !== "operational" && severity(state) >= 0 ? state : null;
}

// What the page shows for a component: the worse of what the checks see and what an open
// incident listing the component declares. A person can make it look worse, never better.
// With no known light and no declaration the component is shown as operational only if the
// light is explicitly operational; an unknown light with no incident stays operational
// because nothing has detected a problem.
export function displayedState(light, declaredStates = []) {
  return worst(light, declaredStates) ?? "operational";
}

export function overallState(componentStates) {
  return worst(componentStates) ?? "operational";
}

// A day's state from Upptime's minutes down that day.
export function dayState(minutesDown) {
  const m = Number(minutesDown) || 0;
  if (m <= 0) return "operational";
  if (m < 10) return "degraded_performance";
  if (m < 60) return "partial_outage";
  return "major_outage";
}
