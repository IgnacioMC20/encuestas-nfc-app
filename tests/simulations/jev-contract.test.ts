import assert from "node:assert/strict";
import { test } from "node:test";
import {
  JEV_FIXTURE_ENDPOINT,
  runJevFixtureSimulation,
  type JevSystemOneResult,
} from "./jev-contract";

const confidentFixture: JevSystemOneResult = {
  model: "jev-fixture-only",
  answers: {
    category: {
      type: "choice",
      choice: "billing",
      confidence: 0.91,
      probabilities: { billing: 0.91, nfc: 0.02, survey: 0.01, access: 0.02, other: 0.02, unclear: 0.02 },
    },
    priority: {
      type: "choice",
      choice: "high",
      confidence: 0.82,
      probabilities: { urgent: 0.08, high: 0.82, normal: 0.06, low: 0.02, unclear: 0.02 },
    },
    needsReview: { type: "noul", noul: 0.06 },
  },
  usage: { input_tokens: 112, output_tokens: 0 },
};

const ambiguousFixture: JevSystemOneResult = {
  model: "jev-fixture-only",
  answers: {
    category: {
      type: "choice",
      choice: "unclear",
      confidence: 0.48,
      probabilities: { billing: 0.18, nfc: 0.12, survey: 0.08, access: 0.09, other: 0.05, unclear: 0.48 },
    },
    priority: {
      type: "choice",
      choice: "unclear",
      confidence: 0.53,
      probabilities: { urgent: 0.12, high: 0.19, normal: 0.16, low: 0.08, unclear: 0.45 },
    },
    needsReview: { type: "noul", noul: 0.84 },
  },
  usage: { input_tokens: 59, output_tokens: 0 },
};

function fetchMock(body: unknown, status = 200) {
  const requests: Array<{ input: RequestInfo | URL; init?: RequestInit }> = [];
  const fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    requests.push({ input, init });
    return new Response(JSON.stringify(body), {
      status,
      headers: { "content-type": "application/json" },
    });
  };

  return { fetch, requests };
}

test("a typed fixture produces category and priority while preserving the synthetic boundary", async () => {
  const mock = fetchMock(confidentFixture);
  const outcome = await runJevFixtureSimulation({
    responseId: "resp_fake_01",
    comment: "Se cobró dos veces el plan mensual esta mañana.",
  }, mock.fetch);

  assert.deepEqual(outcome, {
    kind: "decision",
    category: "billing",
    priority: "high",
    requiresHumanReview: false,
    reportedConfidence: { category: 0.91, priority: 0.82, needsReview: 0.06 },
  });
  assert.equal(mock.requests.length, 1);
  assert.equal(String(mock.requests[0].input), JEV_FIXTURE_ENDPOINT);
  assert.deepEqual(mock.requests[0].init?.headers, { "content-type": "application/json" });
  assert.equal(mock.requests[0].init?.method, "POST");
  assert.equal("authorization" in (mock.requests[0].init?.headers as Record<string, string>), false);
  assert.deepEqual(JSON.parse(String(mock.requests[0].init?.body)), {
    state: { responseId: "resp_fake_01", comment: "Se cobró dos veces el plan mensual esta mañana." },
    questions: {
      category: {
        type: "choice",
        instructions: "Clasifica el comentario; elige unclear si faltan datos para decidir.",
        criteria: { billing: null, nfc: null, survey: null, access: null, other: null, unclear: null },
      },
      priority: {
        type: "choice",
        instructions: "Sugiere prioridad operativa; elige unclear si el comentario no justifica una prioridad.",
        criteria: { urgent: null, high: null, normal: null, low: null, unclear: null },
      },
      needsReview: {
        type: "noul",
        instructions: "¿Hace falta revisión humana antes de actuar sobre esta clasificación?",
      },
    },
  });
});

test("an ambiguous response is routed for human review", async () => {
  const mock = fetchMock(ambiguousFixture);
  const outcome = await runJevFixtureSimulation({
    responseId: "resp_fake_02",
    comment: "Me pasó algo con eso, no sé si se guardó.",
  }, mock.fetch);

  assert.equal(outcome.kind, "decision");
  if (outcome.kind !== "decision") return;
  assert.equal(outcome.category, "unclear");
  assert.equal(outcome.priority, "unclear");
  assert.equal(outcome.requiresHumanReview, true);
});

test("provider and malformed-fixture failures do not produce an automated classification", async () => {
  const rateLimited = await runJevFixtureSimulation(
    { responseId: "resp_fake_03", comment: "No carga la encuesta." },
    fetchMock({ error: "rate_limited" }, 429).fetch,
  );
  assert.deepEqual(rateLimited, { kind: "provider_error", status: 429 });

  const malformed = await runJevFixtureSimulation(
    { responseId: "resp_fake_04", comment: "No carga la encuesta." },
    fetchMock({ model: "jev-fixture-only", answers: {} }, 200).fetch,
  );
  assert.deepEqual(malformed, { kind: "invalid_fixture" });
});

test("a rejected mocked fetch is reported as a connection failure", async () => {
  const outcome = await runJevFixtureSimulation(
    { responseId: "resp_fake_05", comment: "No puedo entrar." },
    async () => { throw new Error("fixture timeout"); },
  );

  assert.deepEqual(outcome, { kind: "connection_error" });
});
