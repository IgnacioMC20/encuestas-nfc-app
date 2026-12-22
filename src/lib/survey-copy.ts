import { randomUUID } from "node:crypto";
import type { SurveyDefinition, SurveyQuestion } from "./survey-contract";

export const EMPTY_SURVEY_DEFINITION: SurveyDefinition = {
  title: "Encuesta sin título",
  description: "",
  thankYouMessage: "Gracias por compartir tu opinión.",
  questions: [],
};

export function copySurveyDefinition(
  source: SurveyDefinition,
  selectedQuestionIds?: readonly string[],
): SurveyDefinition {
  const selectedIds = selectedQuestionIds === undefined ? null : new Set(selectedQuestionIds);
  const usedIds = new Set(
    source.questions.flatMap((question) => [question.id, ...(question.options?.map((option) => option.id) ?? [])]),
  );
  const questions = source.questions
    .filter((question) => selectedIds === null || selectedIds.has(question.id))
    .map((question) => copyQuestion(question, usedIds));

  const metadata = selectedIds === null ? source : EMPTY_SURVEY_DEFINITION;
  return {
    title: metadata.title,
    description: metadata.description,
    thankYouMessage: metadata.thankYouMessage,
    questions,
  };
}

function copyQuestion(question: SurveyQuestion, usedIds: Set<string>): SurveyQuestion {
  return {
    ...question,
    id: createUniqueId(usedIds),
    ...(question.options
      ? { options: question.options.map((option) => ({ ...option, id: createUniqueId(usedIds) })) }
      : {}),
  };
}

function createUniqueId(usedIds: Set<string>): string {
  let id = randomUUID();
  while (usedIds.has(id)) {
    id = randomUUID();
  }
  usedIds.add(id);
  return id;
}
