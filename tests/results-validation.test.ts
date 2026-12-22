import assert from "node:assert/strict";
import { test } from "node:test";
import { listDays, parseResultsFilters } from "../src/lib/results-validation";
import { buildMetricResults } from "../src/lib/results-server";

test("defaults use Guatemala's calendar and include today", () => {
  const parsed = parseResultsFilters(new URLSearchParams(), new Date("2026-12-15T03:00:00Z"));
  assert.deepEqual(parsed, {
    filters: { formId: null, from: "2026-11-15", to: "2026-12-14", timeZone: "America/Guatemala" },
    page: 1,
  });
  assert.equal(listDays(parsed!.filters.from, parsed!.filters.to).length, 30);
});

test("validates calendar dates and normalizes pages", () => {
  for (const query of [
    "from=2026-02-30&to=2026-03-01",
    "from=2026-12-02&to=2026-12-01",
    "from=2000-01-01&to=2026-12-01",
    "from=2026-1-01&to=2026-12-01",
  ]) assert.equal(parseResultsFilters(new URLSearchParams(query)), null);
  assert.deepEqual(listDays("2024-02-28", "2024-03-01"), ["2024-02-28", "2024-02-29", "2024-03-01"]);
  for (const page of ["-1", "0", "1.5", "invalid", "99999999999999999999"]) {
    assert.equal(parseResultsFilters(new URLSearchParams(`from=2026-01-01&to=2026-01-02&page=${page}`))?.page, 1);
  }
});

test("combines compatible metric versions and excludes invalid or omitted answers", () => {
  const base = {
    tenantId: "tenant-a", tenantName: "Negocio A", formId: "form", formTitle: "Encuesta", questionId: "q", questionLabel: "Anterior",
    metric: "SATISFACTION" as const, min: 1, max: 5, versionNumber: 1, value: 5, count: BigInt(2),
  };
  const result = buildMetricResults([
    base,
    { ...base, questionLabel: "Actual", versionNumber: 2, value: 1, count: BigInt(1) },
    { ...base, versionNumber: 2, value: null, count: BigInt(8) },
    { ...base, versionNumber: 2, value: 6, count: BigInt(4) },
    { ...base, versionNumber: 3, min: 2, value: null, count: BigInt(0) },
    { ...base, metric: "RECOMMENDATION", min: 0, max: 10, value: 6, count: BigInt(1) },
    { ...base, metric: "RECOMMENDATION", min: 0, max: 10, value: 8, count: BigInt(1) },
    { ...base, metric: "RECOMMENDATION", min: 0, max: 10, value: 10, count: BigInt(2) },
  ]);
  assert.equal(result.satisfaction.length, 2);
  assert.equal(result.satisfaction[0].count, 3);
  assert.equal(result.satisfaction[0].average, 11 / 3);
  assert.deepEqual(result.satisfaction[0].versionNumbers, [1, 2]);
  assert.equal(result.satisfaction[0].distribution[4].count, 2);
  assert.equal(result.satisfaction[1].average, null);
  assert.equal(result.recommendation[0].nps, 25);
  assert.deepEqual(result.recommendation[0].passives, { count: 1, percentage: 25 });
});

test("keeps questions and forms with the same scale separate", () => {
  const base = {
    tenantId: "tenant-a", tenantName: "Negocio A", formId: "form-a", formTitle: "Encuesta A", questionId: "q1", questionLabel: "Pregunta",
    metric: "SATISFACTION" as const, min: 1, max: 5, versionNumber: 1, value: 5, count: BigInt(1),
  };
  const { satisfaction } = buildMetricResults([
    base,
    { ...base, questionId: "q2", value: 1 },
    { ...base, formId: "form-b", formTitle: "Encuesta B", value: 3 },
  ]);
  assert.deepEqual(satisfaction.map(({ average, count }) => [average, count]), [[5, 1], [1, 1], [3, 1]]);
});
