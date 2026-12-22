export const JEV_FIXTURE_ENDPOINT = "https://typesafe.invalid/v1/systemone";

export type JevCategory = "billing" | "nfc" | "survey" | "access" | "other" | "unclear";
export type JevPriority = "urgent" | "high" | "normal" | "low" | "unclear";

export interface ChoiceAnswer<T extends string> {
  type: "choice";
  choice: T;
  confidence: number;
  probabilities: Record<T, number>;
}

export interface NoulAnswer {
  type: "noul";
  noul: number;
}

export interface JevSystemOneResult {
  model: string;
  answers: {
    category: ChoiceAnswer<JevCategory>;
    priority: ChoiceAnswer<JevPriority>;
    needsReview: NoulAnswer;
  };
  usage: { input_tokens: number | null; output_tokens: number | null };
}

export type JevTriageOutcome =
  | {
      kind: "decision";
      category: JevCategory;
      priority: JevPriority;
      requiresHumanReview: boolean;
      reportedConfidence: { category: number; priority: number; needsReview: number };
    }
  | { kind: "provider_error"; status: number }
  | { kind: "invalid_fixture" }
  | { kind: "connection_error" };

interface JevFixtureRequest {
  state: { responseId: string; comment: string };
  questions: {
    category: { type: "choice"; instructions: string; criteria: Record<JevCategory, null> };
    priority: { type: "choice"; instructions: string; criteria: Record<JevPriority, null> };
    needsReview: { type: "noul"; instructions: string };
  };
}

type FetchImplementation = (
  input: RequestInfo | URL,
  init?: RequestInit,
) => Promise<Response>;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isFiniteProbability(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 1;
}

function isChoiceAnswer<T extends string>(
  value: unknown,
  allowed: readonly T[],
): value is ChoiceAnswer<T> {
  if (!isRecord(value) || value.type !== "choice" || typeof value.choice !== "string") return false;
  if (!allowed.includes(value.choice as T) || !isFiniteProbability(value.confidence)) return false;
  if (!isRecord(value.probabilities)) return false;
  const probabilities = value.probabilities;

  return allowed.every((choice) => isFiniteProbability(probabilities[choice]));
}

function readDecision(value: unknown): JevSystemOneResult | null {
  if (!isRecord(value) || typeof value.model !== "string" || !isRecord(value.answers)) return null;
  if (!isRecord(value.usage)) return null;
  if (!isChoiceAnswer(value.answers.category, ["billing", "nfc", "survey", "access", "other", "unclear"])) return null;
  if (!isChoiceAnswer(value.answers.priority, ["urgent", "high", "normal", "low", "unclear"])) return null;
  if (!isRecord(value.answers.needsReview) || value.answers.needsReview.type !== "noul") return null;
  if (!isFiniteProbability(value.answers.needsReview.noul)) return null;
  if (value.usage.input_tokens !== null && typeof value.usage.input_tokens !== "number") return null;
  if (value.usage.output_tokens !== null && typeof value.usage.output_tokens !== "number") return null;

  return value as unknown as JevSystemOneResult;
}

function buildRequest(responseId: string, comment: string): JevFixtureRequest {
  return {
    state: { responseId, comment },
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
  };
}

export async function runJevFixtureSimulation(
  input: { responseId: string; comment: string },
  fetchImplementation: FetchImplementation,
): Promise<JevTriageOutcome> {
  let response: Response;

  try {
    response = await fetchImplementation(JEV_FIXTURE_ENDPOINT, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(buildRequest(input.responseId, input.comment)),
    });
  } catch {
    return { kind: "connection_error" };
  }

  if (!response.ok) return { kind: "provider_error", status: response.status };

  let body: unknown;
  try {
    body = await response.json();
  } catch {
    return { kind: "invalid_fixture" };
  }

  const result = readDecision(body);
  if (!result) return { kind: "invalid_fixture" };

  const { category, priority, needsReview } = result.answers;
  const requiresHumanReview =
    category.choice === "unclear" ||
    priority.choice === "unclear" ||
    category.confidence < 0.7 ||
    priority.confidence < 0.7 ||
    needsReview.noul >= 0.5;

  return {
    kind: "decision",
    category: category.choice,
    priority: priority.choice,
    requiresHumanReview,
    reportedConfidence: {
      category: category.confidence,
      priority: priority.confidence,
      needsReview: needsReview.noul,
    },
  };
}
