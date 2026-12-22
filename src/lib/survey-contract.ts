export type QuestionType = "RATING" | "SCALE" | "TEXT" | "SINGLE_CHOICE" | "YES_NO";

export type QuestionMetric = "SATISFACTION" | "RECOMMENDATION";

export type SurveyQuestion = {
  id: string;
  type: QuestionType;
  label: string;
  required: boolean;
  metric?: QuestionMetric;
  min?: number;
  max?: number;
  options?: { id: string; label: string }[];
};

export type SurveyDefinition = {
  title: string;
  description: string;
  thankYouMessage: string;
  questions: SurveyQuestion[];
};

export type WorkspaceRole = "OWNER" | "ADMIN" | "VIEWER";

export type SurveyForm = {
  id: string;
  title: string;
  slug: string;
  status: "DRAFT" | "PUBLISHED" | "ARCHIVED";
  draftDefinition: SurveyDefinition;
  latestVersion: { id: string; versionNumber: number; publishedAt: string } | null;
  updatedAt: string;
};

export type SurveyTag = {
  id: string;
  formId: string;
  formTitle: string;
  token: string;
  active: boolean;
  createdAt: string;
  url: string;
  qrDataUrl: string;
};

export type PublicSurvey = {
  tenantName: string;
  versionId: string;
  definition: SurveyDefinition;
  snapshotToken: string;
};

export type SurveyAnswer = string | number | boolean;
export type SurveyAnswers = Record<string, SurveyAnswer>;

export const QUESTION_LABELS: Record<QuestionType, string> = {
  RATING: "Calificación",
  SCALE: "Escala numérica",
  TEXT: "Texto libre",
  SINGLE_CHOICE: "Opción única",
  YES_NO: "Sí o no",
};
