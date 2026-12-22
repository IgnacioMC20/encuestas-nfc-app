import assert from "node:assert/strict";
import { test } from "node:test";
import type { SurveyDefinition } from "../src/lib/survey-contract";
import {
  SURVEY_LIMITS,
  validateSurveyAnswers,
  validateSurveyDefinition,
} from "../src/lib/survey-validation";

function definition(questions: SurveyDefinition["questions"] = []): SurveyDefinition {
  return {
    title: "Encuesta de prueba",
    description: "",
    thankYouMessage: "Gracias",
    questions,
  };
}

function question(
  id: string,
  type: SurveyDefinition["questions"][number]["type"],
  overrides: Partial<SurveyDefinition["questions"][number]> = {},
): SurveyDefinition["questions"][number] {
  return { id, type, label: `Pregunta ${id}`, required: false, ...overrides };
}

test("normalizes definitions for each supported question type", () => {
  const input = definition([
    question("rating", "RATING"),
    question("scale", "SCALE"),
    question("text", "TEXT"),
    question("choice", "SINGLE_CHOICE", {
      options: [{ id: "yes", label: " Sí " }, { id: "no", label: "No" }],
    }),
    question("boolean", "YES_NO"),
  ]);

  const result = validateSurveyDefinition(input, true);

  assert.deepEqual(result.fieldErrors, {});
  assert.deepEqual(result.value?.questions.map(({ type, min, max }) => ({ type, min, max })), [
    { type: "RATING", min: 1, max: 5 },
    { type: "SCALE", min: 0, max: 10 },
    { type: "TEXT", min: undefined, max: undefined },
    { type: "SINGLE_CHOICE", min: undefined, max: undefined },
    { type: "YES_NO", min: undefined, max: undefined },
  ]);
  assert.equal(result.value?.questions[3].options?.[0].label, "Sí");
});

test("accepts only valid answer shapes, ranges, known IDs and choice options", () => {
  const survey = definition([
    question("rating", "RATING", { required: true }),
    question("scale", "SCALE", { min: 2, max: 8 }),
    question("text", "TEXT"),
    question("choice", "SINGLE_CHOICE", {
      options: [{ id: "one", label: "Uno" }, { id: "two", label: "Dos" }],
    }),
    question("boolean", "YES_NO", { required: true }),
  ]);

  const valid = validateSurveyAnswers({
    rating: 5,
    scale: 2,
    text: "x".repeat(SURVEY_LIMITS.textAnswer),
    choice: "two",
    boolean: false,
  }, survey);
  assert.deepEqual(valid.value, {
    rating: 5,
    scale: 2,
    text: "x".repeat(SURVEY_LIMITS.textAnswer),
    choice: "two",
    boolean: false,
  });

  assert.equal(validateSurveyAnswers({ rating: 0, boolean: "sí" }, survey).value, null);
  assert.equal(validateSurveyAnswers({ rating: 3.5, boolean: true }, survey).value, null);
  assert.equal(validateSurveyAnswers({ rating: 3, boolean: true, extra: "respuesta" }, survey).value, null);
  assert.equal(validateSurveyAnswers({ rating: 3, boolean: true, choice: "foreign-option" }, survey).value, null);
  assert.equal(validateSurveyAnswers({ rating: 3, boolean: true, text: "x".repeat(2_001) }, survey).value, null);
  assert.equal(validateSurveyAnswers({ boolean: true }, survey).value, null);
  assert.equal(validateSurveyAnswers([], survey).value, null);
});

test("requires nonblank answers only for required questions", () => {
  const survey = definition([
    question("required-text", "TEXT", { required: true }),
    question("optional-text", "TEXT"),
  ]);

  assert.equal(validateSurveyAnswers({ "required-text": "  " }, survey).value, null);
  assert.deepEqual(validateSurveyAnswers({ "required-text": "ok", "optional-text": "" }, survey).value, {
    "required-text": "ok",
    "optional-text": "",
  });
});

test("enforces ranges, option counts, and metric compatibility", () => {
  const invalidRanges = validateSurveyDefinition(definition([
    question("bad-rating", "RATING", { min: 0, max: 5 }),
    question("bad-scale", "SCALE", { min: 4, max: 4 }),
    question("bad-fraction", "SCALE", { min: 0.5, max: 10 }),
  ]));
  assert.ok("questions.0.range" in invalidRanges.fieldErrors);
  assert.ok("questions.1.range" in invalidRanges.fieldErrors);
  assert.ok("questions.2.range" in invalidRanges.fieldErrors);

  const invalidMetrics = validateSurveyDefinition(definition([
    question("satisfaction-scale", "SCALE", { metric: "SATISFACTION" }),
    question("recommendation-rating", "RATING", { metric: "RECOMMENDATION" }),
    question("recommendation-narrow", "SCALE", { min: 1, max: 5, metric: "RECOMMENDATION" }),
  ]));
  assert.ok("questions.0.metric" in invalidMetrics.fieldErrors);
  assert.ok("questions.1.metric" in invalidMetrics.fieldErrors);
  assert.ok("questions.2.range" in invalidMetrics.fieldErrors);

  const tooFewOptions = validateSurveyDefinition(definition([
    question("choice", "SINGLE_CHOICE", { options: [{ id: "only", label: "Una" }] }),
  ]), true);
  assert.ok("questions.0.options" in tooFewOptions.fieldErrors);
  const tooManyOptions = validateSurveyDefinition(definition([
    question("choice", "SINGLE_CHOICE", {
      options: Array.from({ length: SURVEY_LIMITS.options + 1 }, (_, index) => ({
        id: `option-${index}`,
        label: `Opción ${index}`,
      })),
    }),
  ]));
  assert.ok("questions.0.options" in tooManyOptions.fieldErrors);
});

test("rejects duplicate question and option IDs", () => {
  const result = validateSurveyDefinition(definition([
    question("same", "TEXT"),
    question("same", "YES_NO"),
    question("choice", "SINGLE_CHOICE", {
      options: [{ id: "duplicate", label: "Uno" }, { id: "duplicate", label: "Dos" }],
    }),
  ]));

  assert.ok("questions.1.id" in result.fieldErrors);
  assert.ok("questions.2.options.1.id" in result.fieldErrors);
});

test("does not treat inherited object properties as submitted answers", () => {
  const survey = definition([
    question("constructor", "TEXT", { required: true }),
    question("__proto__", "YES_NO", { required: true }),
  ]);

  assert.equal(validateSurveyDefinition(survey, true).value, null);
  assert.equal(validateSurveyAnswers({}, survey).value, null);
});

test("allows empty drafts but requires publishable titles, questions, labels and choices", () => {
  const emptyDraft = validateSurveyDefinition(definition());
  assert.deepEqual(emptyDraft.value?.questions, []);
  assert.equal(validateSurveyDefinition(definition(), true).value, null);

  const incomplete = validateSurveyDefinition({
    ...definition([
      question("blank", "TEXT", { label: "  " }),
      question("choice", "SINGLE_CHOICE", { options: [{ id: "one", label: " " }] }),
    ]),
    title: " ",
  }, true);
  assert.equal(incomplete.value, null);
  assert.ok("title" in incomplete.fieldErrors);
  assert.ok("questions.0.label" in incomplete.fieldErrors);
  assert.ok("questions.1.options" in incomplete.fieldErrors);
});

test("enforces product text and question-count limits", () => {
  const tooLong = validateSurveyDefinition({
    ...definition([
      question("q", "TEXT", { label: "q".repeat(SURVEY_LIMITS.questionLabel + 1) }),
    ]),
    title: "t".repeat(SURVEY_LIMITS.title + 1),
    description: "d".repeat(SURVEY_LIMITS.description + 1),
    thankYouMessage: "g".repeat(SURVEY_LIMITS.thankYouMessage + 1),
  });
  assert.ok("title" in tooLong.fieldErrors);
  assert.ok("description" in tooLong.fieldErrors);
  assert.ok("thankYouMessage" in tooLong.fieldErrors);
  assert.ok("questions.0.label" in tooLong.fieldErrors);
  assert.ok("questions" in validateSurveyDefinition(definition(
    Array.from({ length: SURVEY_LIMITS.questions + 1 }, (_, index) => question(`q-${index}`, "TEXT")),
  )).fieldErrors);

  const tooLongOption = validateSurveyDefinition(definition([
    question("choice", "SINGLE_CHOICE", {
      options: [
        { id: "a", label: "A" },
        { id: "b", label: "B".repeat(SURVEY_LIMITS.optionLabel + 1) },
      ],
    }),
  ]));
  assert.ok("questions.0.options.1.label" in tooLongOption.fieldErrors);
});
