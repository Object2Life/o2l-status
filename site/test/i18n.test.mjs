import assert from "node:assert/strict";
import { test } from "node:test";
import { messageKeys, pickLocale, t } from "../src/i18n.mjs";

test("any pt-* browser language picks pt-PT", () => {
  assert.equal(pickLocale(["pt-BR", "en-US"]), "pt-PT");
  assert.equal(pickLocale(["pt-PT"]), "pt-PT");
  assert.equal(pickLocale(["pt"]), "pt-PT");
  assert.equal(pickLocale(["en-US", "pt-BR"]), "pt-PT");
  assert.equal(pickLocale(["PT-br"]), "pt-PT");
});

test("everything else picks en", () => {
  assert.equal(pickLocale(["en-US"]), "en");
  assert.equal(pickLocale(["es-ES", "fr"]), "en");
  assert.equal(pickLocale(["ptx"]), "en");
  assert.equal(pickLocale([]), "en");
  assert.equal(pickLocale(undefined), "en");
});

test("a stored manual choice overrides the browser", () => {
  assert.equal(pickLocale(["pt-BR"], "en"), "en");
  assert.equal(pickLocale(["en-US"], "pt-PT"), "pt-PT");
  assert.equal(pickLocale(["pt-BR"], "de"), "pt-PT");
});

test("both locales have every message", () => {
  assert.deepEqual(messageKeys("pt-PT").sort(), messageKeys("en").sort());
});

test("states, stages, the detected note and day labels are translated", () => {
  assert.equal(t("en", "headline_affected", { state: "partial_outage" }), "Some systems are affected: Partial Outage");
  assert.equal(t("pt-PT", "headline_affected", { state: "partial_outage" }), "Alguns sistemas estão afetados: Interrupção parcial");
  assert.equal(t("pt-PT", "stage", { stage: "monitoring" }), "Em monitorização");
  assert.equal(
    t("en", "detected", { at: "2026-12-03T09:05:00Z" }),
    "Detected by our automated checks at 09:05 UTC. We have not posted an update yet.",
  );
  assert.match(t("pt-PT", "detected", { at: "2026-12-03T09:05:00Z" }), /às 09:05 UTC/);
  // A failure that began on an earlier day carries its date.
  assert.equal(
    t("en", "detected", { at: "2026-12-02T20:18:00Z", now: "2026-12-03T14:00:00Z" }),
    "Detected by our automated checks at 2 Dec 2026, 20:18 UTC. We have not posted an update yet.",
  );
  assert.match(
    t("pt-PT", "detected", { at: "2026-12-02T20:18:00Z", now: "2026-12-03T14:00:00Z" }),
    /automáticas a 2 de dezembro de 2026, às 20:18 UTC\./,
  );
  assert.equal(t("en", "day", { date: "2026-12-02", state: "no_data" }), "2 Dec 2026: No data");
  assert.match(t("pt-PT", "day", { date: "2026-12-02", state: "operational" }), /^2 de dezembro de 2026: Operacional$/);
  assert.equal(t("en", "uptime", { value: 99.95 }), "99.95% uptime");
  assert.match(t("pt-PT", "uptime", { value: 99.95 }), /^99,95\s?% de disponibilidade$/);
});
