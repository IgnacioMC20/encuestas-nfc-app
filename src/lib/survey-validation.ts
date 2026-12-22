import type {
  QuestionMetric,
  SurveyAnswer,
  SurveyAnswers,
  SurveyDefinition,
  SurveyQuestion,
} from "./survey-contract";

export const SURVEY_LIMITS = {
  title: 160,
  description: 500,
  thankYouMessage: 500,
  questionLabel: 300,
  optionLabel: 160,
  textAnswer: 2_000,
  questions: 20,
  options: 10,
  scaleMin: 0,
  scaleMax: 10,
} as const;

export type SurveyValidationResult<T> =
  | { value: T; fieldErrors: Record<string, never> }
  | { value: null; fieldErrors: Record<string, string> };

const QUESTION_TYPES = ["RATING", "SCALE", "TEXT", "SINGLE_CHOICE", "YES_NO"] as const;
const QUESTION_METRICS = ["SATISFACTION", "RECOMMENDATION"] as const;
const ID_PATTERN = /^[A-Za-z0-9_-]{1,80}$/;
const UNSAFE_IDS = new Set(["__proto__", "prototype", "constructor"]);

export function validateSurveyDefinition(
  input: unknown,
  requirePublishable = false,
): SurveyValidationResult<SurveyDefinition> {
  const fieldErrors = createFieldErrors();
  if (!isRecord(input)) {
    return { value: null, fieldErrors: { definition: "La encuesta tiene un formato inválido." } };
  }

  const title = validateText(input.title, SURVEY_LIMITS.title, "title", fieldErrors);
  const description = validateText(input.description, SURVEY_LIMITS.description, "description", fieldErrors);
  const thankYouMessage = validateText(
    input.thankYouMessage,
    SURVEY_LIMITS.thankYouMessage,
    "thankYouMessage",
    fieldErrors,
  );

  if (!Array.isArray(input.questions)) {
    fieldErrors.questions = "Agrega preguntas con un formato válido.";
  } else if (input.questions.length > SURVEY_LIMITS.questions) {
    fieldErrors.questions = `La encuesta admite hasta ${SURVEY_LIMITS.questions} preguntas.`;
  } else if (requirePublishable && input.questions.length === 0) {
    fieldErrors.questions = "Agrega al menos una pregunta antes de publicar.";
  }

  const questions: SurveyQuestion[] = [];
  const ids = new Set<string>();
  if (Array.isArray(input.questions) && input.questions.length <= SURVEY_LIMITS.questions) {
    input.questions.forEach((item, index) => {
      const path = `questions.${index}`;
      if (!isRecord(item)) {
        fieldErrors[path] = "La pregunta tiene un formato inválido.";
        return;
      }

      const id = typeof item.id === "string" ? item.id.trim() : "";
      if (!isSafeId(id)) {
        fieldErrors[`${path}.id`] = "El identificador de la pregunta no es válido.";
      } else if (ids.has(id)) {
        fieldErrors[`${path}.id`] = "Cada pregunta debe tener un identificador único.";
      } else {
        ids.add(id);
      }

      if (typeof item.type !== "string" || !QUESTION_TYPES.includes(item.type as (typeof QUESTION_TYPES)[number])) {
        fieldErrors[`${path}.type`] = "Elige un tipo de pregunta válido.";
        return;
      }

      const type = item.type as SurveyQuestion["type"];
      const label = validateText(item.label, SURVEY_LIMITS.questionLabel, `${path}.label`, fieldErrors);
      if (requirePublishable && !label) {
        fieldErrors[`${path}.label`] = "Escribe la pregunta antes de publicar.";
      }
      if (typeof item.required !== "boolean") {
        fieldErrors[`${path}.required`] = "Indica si esta pregunta es obligatoria.";
      }

      let metric: QuestionMetric | undefined;
      if (item.metric !== undefined) {
        if (typeof item.metric !== "string" || !QUESTION_METRICS.includes(item.metric as (typeof QUESTION_METRICS)[number])) {
          fieldErrors[`${path}.metric`] = "La métrica seleccionada no es válida.";
        } else if (
          (item.metric === "SATISFACTION" && type !== "RATING") ||
          (item.metric === "RECOMMENDATION" && type !== "SCALE")
        ) {
          fieldErrors[`${path}.metric`] = "La métrica no corresponde al tipo de pregunta.";
        } else {
          metric = item.metric as QuestionMetric;
        }
      }

      let min: number | undefined;
      let max: number | undefined;
      if (type === "RATING") {
        if ((item.min !== undefined && item.min !== 1) || (item.max !== undefined && item.max !== 5)) {
          fieldErrors[`${path}.range`] = "La calificación debe usar una escala de 1 a 5.";
        }
        min = 1;
        max = 5;
      } else if (type === "SCALE") {
        const rawMin = item.min === undefined ? 0 : item.min;
        const rawMax = item.max === undefined ? 10 : item.max;
        min = typeof rawMin === "number" ? rawMin : 0;
        max = typeof rawMax === "number" ? rawMax : 10;
        if (
          typeof rawMin !== "number" ||
          typeof rawMax !== "number" ||
          !Number.isInteger(min) ||
          !Number.isInteger(max) ||
          min < SURVEY_LIMITS.scaleMin ||
          max > SURVEY_LIMITS.scaleMax ||
          min >= max
        ) {
          fieldErrors[`${path}.range`] = `La escala debe tener enteros entre ${SURVEY_LIMITS.scaleMin} y ${SURVEY_LIMITS.scaleMax}, con un mínimo menor al máximo.`;
        }
        if (metric === "RECOMMENDATION" && (min !== 0 || max !== 10)) {
          fieldErrors[`${path}.range`] = "La recomendación usa una escala de 0 a 10.";
        }
      } else if (item.min !== undefined || item.max !== undefined) {
        fieldErrors[`${path}.range`] = "Este tipo de pregunta no admite una escala numérica.";
      }

      let options: SurveyQuestion["options"];
      if (type === "SINGLE_CHOICE") {
        if (item.options !== undefined && !Array.isArray(item.options)) {
          fieldErrors[`${path}.options`] = "Las opciones tienen un formato inválido.";
        } else {
          const rawOptions = Array.isArray(item.options) ? item.options : [];
          if (rawOptions.length > SURVEY_LIMITS.options) {
            fieldErrors[`${path}.options`] = `Cada pregunta admite hasta ${SURVEY_LIMITS.options} opciones.`;
          } else if (requirePublishable && rawOptions.length < 2) {
            fieldErrors[`${path}.options`] = "Agrega al menos dos opciones antes de publicar.";
          }

          const optionIds = new Set<string>();
          options = rawOptions.flatMap((option, optionIndex) => {
            const optionPath = `${path}.options.${optionIndex}`;
            if (!isRecord(option)) {
              fieldErrors[optionPath] = "La opción tiene un formato inválido.";
              return [];
            }
            const optionId = typeof option.id === "string" ? option.id.trim() : "";
            if (!isSafeId(optionId)) {
              fieldErrors[`${optionPath}.id`] = "El identificador de la opción no es válido.";
            } else if (optionIds.has(optionId)) {
              fieldErrors[`${optionPath}.id`] = "Cada opción debe tener un identificador único.";
            } else {
              optionIds.add(optionId);
            }
            const optionLabel = validateText(
              option.label,
              SURVEY_LIMITS.optionLabel,
              `${optionPath}.label`,
              fieldErrors,
            );
            if (requirePublishable && !optionLabel) {
              fieldErrors[`${optionPath}.label`] = "Escribe una etiqueta para cada opción.";
            }
            return [{ id: optionId, label: optionLabel ?? "" }];
          });
        }
      } else if (item.options !== undefined) {
        fieldErrors[`${path}.options`] = "Este tipo de pregunta no admite opciones.";
      }

      questions.push({
        id,
        type,
        label: label ?? "",
        required: item.required === true,
        ...(metric ? { metric } : {}),
        ...(min !== undefined ? { min } : {}),
        ...(max !== undefined ? { max } : {}),
        ...(options !== undefined ? { options } : {}),
      });
    });
  }

  if (requirePublishable && !(title ?? "").trim()) {
    fieldErrors.title = "Escribe un título antes de publicar.";
  }

  if (Object.keys(fieldErrors).length > 0 || title === null || description === null || thankYouMessage === null) {
    return { value: null, fieldErrors };
  }

  return {
    value: {
      title: title ?? "",
      description: description ?? "",
      thankYouMessage: thankYouMessage ?? "",
      questions,
    },
    fieldErrors: {},
  };
}

export function validateSurveyAnswers(
  input: unknown,
  definition: SurveyDefinition,
): SurveyValidationResult<SurveyAnswers> {
  if (!isRecord(input)) {
    return { value: null, fieldErrors: { answers: "Envía las respuestas con un formato válido." } };
  }

  const fieldErrors = createFieldErrors();
  const questionsById = new Map(definition.questions.map((question) => [question.id, question]));
  const answers: SurveyAnswers = {};
  const entries = Object.entries(input);

  if (entries.length > SURVEY_LIMITS.questions) {
    return { value: null, fieldErrors: { answers: "La encuesta contiene demasiadas respuestas." } };
  }

  for (const [id, value] of entries) {
    const question = questionsById.get(id);
    if (!question) {
      fieldErrors[id] = "La pregunta ya no forma parte de esta encuesta.";
      continue;
    }
    const valid = validateAnswer(question, value, fieldErrors);
    if (valid !== null) {
      answers[id] = valid;
    }
  }

  for (const question of definition.questions) {
    if (question.required && !Object.hasOwn(input, question.id)) {
      fieldErrors[question.id] = "Responde esta pregunta.";
    }
  }

  if (Object.keys(fieldErrors).length > 0) {
    return { value: null, fieldErrors };
  }
  return { value: answers, fieldErrors: {} };
}

function validateAnswer(
  question: SurveyQuestion,
  value: unknown,
  fieldErrors: Record<string, string>,
): SurveyAnswer | null {
  switch (question.type) {
    case "RATING":
      if (typeof value !== "number" || !Number.isInteger(value) || value < 1 || value > 5) {
        fieldErrors[question.id] = "Elige una calificación del 1 al 5.";
        return null;
      }
      return value;
    case "SCALE":
      if (
        typeof value !== "number" ||
        !Number.isInteger(value) ||
        value < (question.min ?? 0) ||
        value > (question.max ?? 10)
      ) {
        fieldErrors[question.id] = "Elige un número dentro de la escala.";
        return null;
      }
      return value;
    case "TEXT":
      if (typeof value !== "string" || value.length > SURVEY_LIMITS.textAnswer) {
        fieldErrors[question.id] = `La respuesta debe tener hasta ${SURVEY_LIMITS.textAnswer} caracteres.`;
        return null;
      }
      if (question.required && !value.trim()) {
        fieldErrors[question.id] = "Responde esta pregunta.";
        return null;
      }
      return value;
    case "SINGLE_CHOICE":
      if (
        typeof value !== "string" ||
        !question.options?.some((option) => option.id === value)
      ) {
        fieldErrors[question.id] = "Elige una de las opciones disponibles.";
        return null;
      }
      return value;
    case "YES_NO":
      if (typeof value !== "boolean") {
        fieldErrors[question.id] = "Elige sí o no.";
        return null;
      }
      return value;
  }
}

function validateText(
  value: unknown,
  maxLength: number,
  field: string,
  fieldErrors: Record<string, string>,
): string | null {
  if (typeof value !== "string") {
    fieldErrors[field] = "Escribe un texto válido.";
    return null;
  }
  const trimmed = value.trim();
  if (trimmed.length > maxLength) {
    fieldErrors[field] = `El texto debe tener hasta ${maxLength} caracteres.`;
    return null;
  }
  return trimmed;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isSafeId(value: string): boolean {
  return ID_PATTERN.test(value) && !UNSAFE_IDS.has(value);
}

function createFieldErrors(): Record<string, string> {
  return Object.create(null) as Record<string, string>;
}
