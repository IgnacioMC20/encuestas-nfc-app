import type { SurveyAnswers, SurveyDefinition, WorkspaceRole } from "./survey-contract";

export type ResultsFilters = {
  formId: string | null;
  from: string;
  to: string;
  timeZone: "America/Guatemala";
};

export type MetricIdentity = {
  key: string;
  tenantId: string;
  tenantName: string;
  formId: string;
  formTitle: string;
  questionId: string;
  questionLabel: string;
  min: number;
  max: number;
  versionNumbers: number[];
  count: number;
};

export type MetricSegment = { count: number; percentage: number };

export type SatisfactionResult = MetricIdentity & {
  average: number | null;
  distribution: (MetricSegment & { value: number })[];
};

export type RecommendationResult = MetricIdentity & {
  nps: number | null;
  detractors: MetricSegment;
  passives: MetricSegment;
  promoters: MetricSegment;
};

export type ResultsResponseItem = {
  id: string;
  tenantId: string;
  tenantName: string;
  formId: string;
  formTitle: string;
  versionNumber: number;
  submittedAt: string;
};

export type ResultsWorkspace = {
  tenant: { id: string; name: string } | null;
  role: WorkspaceRole | null;
  businesses: ResultsBusiness[];
  forms: { id: string; title: string; tenantId: string; tenantName: string }[];
  filters: ResultsFilters;
  summary: {
    totalResponses: number;
    daily: { date: string; count: number }[];
    satisfaction: SatisfactionResult[];
    recommendation: RecommendationResult[];
  };
  responses: {
    items: ResultsResponseItem[];
    page: number;
    pageSize: 25;
    totalItems: number;
    totalPages: number;
  };
};

export type ResultsBusiness = {
  tenant: { id: string; name: string };
  role: WorkspaceRole;
  summary: ResultsWorkspace["summary"];
  responses: ResultsResponseItem[];
};

export type ResponseDetail = ResultsResponseItem & {
  versionId: string;
  definition: SurveyDefinition;
  answers: SurveyAnswers;
};

export type ResponseDetailWorkspace = {
  tenant: { id: string; name: string };
  role: WorkspaceRole;
  response: ResponseDetail;
};
