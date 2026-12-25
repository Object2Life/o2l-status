// The page's own text in en and pt-PT, the two locales the dashboard ships. Shared by the build
// (which renders English) and the browser (static/app.js, which re-renders in the chosen locale).
// Incident text written on GitHub is English only and is never passed through here.

export const LOCALES = ["en", "pt-PT"];
export const STORAGE_KEY = "o2l-status-locale";

// A manual choice (stored) wins; else any pt / pt-* browser language -> pt-PT; else en.
export function pickLocale(languages, stored) {
  if (LOCALES.includes(stored)) return stored;
  for (const lang of languages ?? []) {
    if (typeof lang === "string" && /^pt(-|$)/i.test(lang)) return "pt-PT";
  }
  return "en";
}

const STATE_NAMES = {
  en: {
    operational: "Operational",
    under_maintenance: "Under Maintenance",
    degraded_performance: "Degraded Performance",
    partial_outage: "Partial Outage",
    major_outage: "Major Outage",
    no_data: "No data",
  },
  "pt-PT": {
    operational: "Operacional",
    under_maintenance: "Em manutenção",
    degraded_performance: "Desempenho degradado",
    partial_outage: "Interrupção parcial",
    major_outage: "Interrupção grave",
    no_data: "Sem dados",
  },
};

const STAGE_NAMES = {
  en: { investigating: "Investigating", identified: "Identified", monitoring: "Monitoring", resolved: "Resolved" },
  "pt-PT": { investigating: "Em investigação", identified: "Identificado", monitoring: "Em monitorização", resolved: "Resolvido" },
};

const MESSAGES = {
  en: {
    title: () => "Object2Life Status",
    status: () => "Status",
    language: () => "Language",
    headline_ok: () => "All systems operational",
    headline_affected: (p, f) => `Some systems are affected: ${f.state(p.state)}`,
    generated: (p, f) => `Updated ${f.datetime(p.at)}`,
    ongoing: () => "Ongoing incidents",
    components: () => "Components",
    history_label: (p) => `${p.name}: last 90 days`,
    days_ago: () => "90 days ago",
    today: () => "Today",
    uptime: (p, f) => (p.value == null ? "No data yet" : `${f.percent(p.value)} uptime`),
    day: (p, f) => `${f.date(p.date)}: ${f.state(p.state)}`,
    detected: (p, f) =>
      `Detected by our automated checks at ${f.when(p.at, p.now)} UTC. We have not posted an update yet.`,
    affects: () => "Affects",
    last_update: (p, f) => `Last update ${f.datetime(p.at)}`,
    stage: (p, f) => f.stage(p.stage),
    state_name: (p, f) => f.state(p.state),
    datetime_only: (p, f) => f.datetime(p.at),
    history: () => "Incident history",
    no_history: () => "No past incidents.",
    all_incidents: () => "All incidents on GitHub",
    machine: () => "Machine-readable status (JSON)",
    english_only: () => "",
  },
  "pt-PT": {
    title: () => "Estado do Object2Life",
    status: () => "Estado",
    language: () => "Idioma",
    headline_ok: () => "Todos os sistemas operacionais",
    headline_affected: (p, f) => `Alguns sistemas estão afetados: ${f.state(p.state)}`,
    generated: (p, f) => `Atualizado ${f.datetime(p.at)}`,
    ongoing: () => "Incidentes em curso",
    components: () => "Componentes",
    history_label: (p) => `${p.name}: últimos 90 dias`,
    days_ago: () => "Há 90 dias",
    today: () => "Hoje",
    uptime: (p, f) => (p.value == null ? "Ainda sem dados" : `${f.percent(p.value)} de disponibilidade`),
    day: (p, f) => `${f.date(p.date)}: ${f.state(p.state)}`,
    detected: (p, f) =>
      `Detetado pelas nossas verificações automáticas ${f.whenPt(p.at, p.now)} UTC. Ainda não publicámos uma atualização.`,
    affects: () => "Afeta",
    last_update: (p, f) => `Última atualização ${f.datetime(p.at)}`,
    stage: (p, f) => f.stage(p.stage),
    state_name: (p, f) => f.state(p.state),
    datetime_only: (p, f) => f.datetime(p.at),
    history: () => "Histórico de incidentes",
    no_history: () => "Sem incidentes anteriores.",
    all_incidents: () => "Todos os incidentes no GitHub",
    machine: () => "Estado em formato legível por máquina (JSON)",
    english_only: () => "Atualizações publicadas apenas em inglês.",
  },
};

function formatters(locale) {
  const tag = locale === "pt-PT" ? "pt-PT" : "en-GB";
  const fmt = (opts) => new Intl.DateTimeFormat(tag, { timeZone: "UTC", ...opts });
  // pt-PT abbreviated months come out numeric in ICU, so pt-PT spells the month out.
  const dateF = fmt({ day: "numeric", month: locale === "pt-PT" ? "long" : "short", year: "numeric" });
  const timeF = fmt({ hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  const pctF = new Intl.NumberFormat(tag, { style: "percent", minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const asDate = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(v) ? new Date(`${v}T00:00:00Z`) : new Date(v));
  return {
    state: (id) => STATE_NAMES[locale][id] ?? id,
    stage: (id) => STAGE_NAMES[locale][id] ?? id,
    date: (v) => dateF.format(asDate(v)),
    time: (v) => timeF.format(asDate(v)),
    datetime: (v) => `${dateF.format(asDate(v))}, ${timeF.format(asDate(v))} UTC`,
    // HH:MM on the day of the build; with the date when the failure began on an earlier day.
    when: (v, now) => (sameDay(v, now) ? timeF.format(asDate(v)) : `${dateF.format(asDate(v))}, ${timeF.format(asDate(v))}`),
    whenPt: (v, now) =>
      sameDay(v, now) ? `às ${timeF.format(asDate(v))}` : `a ${dateF.format(asDate(v))}, às ${timeF.format(asDate(v))}`,
    // value is a percentage (99.95); truncated values pass through unchanged.
    percent: (value) => pctF.format(value / 100),
  };
}

function sameDay(a, b) {
  return !b || new Date(a).toISOString().slice(0, 10) === new Date(b).toISOString().slice(0, 10);
}

const cache = {};
export function t(locale, key, params = {}) {
  const loc = LOCALES.includes(locale) ? locale : "en";
  cache[loc] ??= formatters(loc);
  const message = MESSAGES[loc][key] ?? MESSAGES.en[key];
  if (!message) throw new Error(`Missing message "${key}"`);
  return message(params, cache[loc]);
}

export function messageKeys(locale) {
  return Object.keys(MESSAGES[locale] ?? {});
}
