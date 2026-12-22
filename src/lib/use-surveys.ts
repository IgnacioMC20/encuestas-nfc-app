"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type Dispatch, type SetStateAction } from "react";
import type {
  PublicSurvey,
  QuestionType,
  SurveyAnswer,
  SurveyAnswers,
  SurveyDefinition,
  SurveyForm,
  SurveyQuestion,
  SurveyTag,
  WorkspaceRole,
} from "./survey-contract";
import { SURVEY_LIMITS } from "./survey-validation";

type ApiFailurePayload = {
  message?: string;
  fieldErrors?: Record<string, string>;
  code?: string;
};

class SurveyApiError extends Error {
  readonly status: number;
  readonly fieldErrors: Record<string, string>;
  readonly code: string | null;

  constructor(message: string, status: number, fieldErrors: Record<string, string>, code: string | null) {
    super(message);
    this.status = status;
    this.fieldErrors = fieldErrors;
    this.code = code;
  }
}

async function apiRequest<T>(url: string, body?: unknown): Promise<T> {
  const response = await fetch(url, {
    method: body === undefined ? "GET" : "POST",
    cache: "no-store",
    headers: body === undefined ? undefined : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const payload: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const errorPayload = isRecord(payload) ? payload as ApiFailurePayload : {};
    throw new SurveyApiError(
      typeof errorPayload.message === "string" ? errorPayload.message : "No se pudo completar la solicitud.",
      response.status,
      isRecord(errorPayload.fieldErrors) ? errorPayload.fieldErrors as Record<string, string> : {},
      typeof errorPayload.code === "string" ? errorPayload.code : null,
    );
  }
  return payload as T;
}

async function putJson<T>(url: string, body: unknown): Promise<T> {
  return apiRequestWithMethod<T>(url, "PUT", body);
}

async function patchJson<T>(url: string, body: unknown): Promise<T> {
  return apiRequestWithMethod<T>(url, "PATCH", body);
}

async function apiRequestWithMethod<T>(url: string, method: "PUT" | "PATCH", body: unknown): Promise<T> {
  const response = await fetch(url, {
    method,
    cache: "no-store",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const payload: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const errorPayload = isRecord(payload) ? payload as ApiFailurePayload : {};
    throw new SurveyApiError(
      typeof errorPayload.message === "string" ? errorPayload.message : "No se pudo completar la solicitud.",
      response.status,
      isRecord(errorPayload.fieldErrors) ? errorPayload.fieldErrors as Record<string, string> : {},
      typeof errorPayload.code === "string" ? errorPayload.code : null,
    );
  }
  return payload as T;
}

export function useFormsWorkspace() {
  const [forms, setForms] = useState<SurveyForm[]>([]);
  const [activeFormId, setActiveFormId] = useState<string | null>(null);
  const [tenant, setTenant] = useState<{ id: string; name: string } | null>(null);
  const [role, setRole] = useState<WorkspaceRole | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isCreating, setIsCreating] = useState(false);
  const [activatingFormId, setActivatingFormId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const requestId = useRef(0);
  const creatingRef = useRef(false);
  const activatingRef = useRef(false);

  const load = useCallback(async () => {
    const currentRequest = ++requestId.current;
    try {
      const tenantPayload = await apiRequest<{ tenant: { id: string; name: string }; role: WorkspaceRole }>("/api/v1/tenant");
      if (currentRequest !== requestId.current) return;
      setTenant({ id: tenantPayload.tenant.id, name: tenantPayload.tenant.name });
      setRole(tenantPayload.role);

      const formsPayload = await apiRequest<{ forms: SurveyForm[]; activeFormId: string | null }>("/api/v1/tenant/forms");
      if (currentRequest !== requestId.current) return;
      setForms(formsPayload.forms);
      setActiveFormId(formsPayload.activeFormId);
    } catch (requestError) {
      if (currentRequest !== requestId.current) return;
      setError(getErrorMessage(requestError));
      setTenant(null);
      setRole(null);
      setForms([]);
      setActiveFormId(null);
    } finally {
      if (currentRequest === requestId.current) setIsLoading(false);
    }
  }, []);

  const refresh = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    await load();
  }, [load]);

  useEffect(() => {
    let active = true;
    queueMicrotask(() => {
      if (active) void load();
    });
    return () => {
      active = false;
      requestId.current += 1;
    };
  }, [load]);

  const createForm = useCallback(async (copy?: { copyFromFormId: string; questionIds?: string[] }): Promise<string | null> => {
    if (!canWrite(role) || creatingRef.current) return null;
    creatingRef.current = true;
    setIsCreating(true);
    setError(null);
    setMessage(null);
    try {
      const payload = await apiRequest<{ form: SurveyForm }>("/api/v1/tenant/forms", copy ?? {});
      await refresh();
      return payload.form.id;
    } catch (requestError) {
      setError(getErrorMessage(requestError));
      return null;
    } finally {
      creatingRef.current = false;
      setIsCreating(false);
    }
  }, [refresh, role]);

  const activateForm = useCallback(async (formId: string): Promise<void> => {
    if (!canWrite(role) || activatingRef.current || !forms.some((form) => form.id === formId && form.status === "PUBLISHED" && form.latestVersion)) return;
    activatingRef.current = true;
    setActivatingFormId(formId);
    setError(null);
    setMessage(null);
    try {
      const payload = await apiRequest<{ activeFormId: string | null }>(
        `/api/v1/tenant/forms/${encodeURIComponent(formId)}/activate`,
        {},
      );
      setActiveFormId(payload.activeFormId);
      setMessage("Encuesta activa actualizada.");
    } catch (requestError) {
      setError(getErrorMessage(requestError));
    } finally {
      activatingRef.current = false;
      setActivatingFormId(null);
    }
  }, [forms, role]);

  return { forms, activeFormId, tenant, role, isLoading, error, message, isCreating, activatingFormId, createForm, activateForm, refresh };
}

export function useFormEditor(formId: string) {
  const [scopeFormId, setScopeFormId] = useState(formId);
  const [loadedFormKey, setLoadedFormKey] = useState<string | null>(null);
  const [form, setForm] = useState<SurveyForm | null>(null);
  const [draftState, setDraftState] = useState<SurveyDefinition | null>(null);
  const [savedDefinition, setSavedDefinition] = useState<SurveyDefinition | null>(null);
  const [role, setRole] = useState<WorkspaceRole | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [isPublishing, setIsPublishing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const draftRef = useRef<SurveyDefinition | null>(null);
  const savedDefinitionRef = useRef<SurveyDefinition | null>(null);
  const loadedFormId = useRef<string | null>(null);
  const requestId = useRef(0);
  const draftRevision = useRef(0);
  const mutationInProgress = useRef(false);

  if (scopeFormId !== formId) {
    setScopeFormId(formId);
    setLoadedFormKey(null);
    setForm(null);
    setDraftState(null);
    setSavedDefinition(null);
    setRole(null);
    setIsSaving(false);
    setIsPublishing(false);
    setError(null);
    setMessage(null);
    setFieldErrors({});
    setIsLoading(true);
  }

  const setDraft = useCallback<Dispatch<SetStateAction<SurveyDefinition | null>>>((update) => {
    if (loadedFormId.current !== formId || !canWrite(role) || mutationInProgress.current) return;
    const current = draftRef.current;
    const next = typeof update === "function" ? update(current) : update;
    if (next === current) return;
    draftRevision.current += 1;
    draftRef.current = next;
    setDraftState(next);
    setError(null);
    setMessage(null);
    setFieldErrors({});
  }, [formId, role]);

  const applyForm = useCallback((nextForm: SurveyForm, replaceDraft: boolean) => {
    loadedFormId.current = nextForm.id;
    setLoadedFormKey(nextForm.id);
    setForm(nextForm);
    savedDefinitionRef.current = nextForm.draftDefinition;
    setSavedDefinition(nextForm.draftDefinition);
    if (replaceDraft) {
      draftRef.current = nextForm.draftDefinition;
      setDraftState(nextForm.draftDefinition);
    }
  }, []);

  useEffect(() => {
    const currentRequest = ++requestId.current;
    mutationInProgress.current = false;
    loadedFormId.current = null;
    draftRef.current = null;
    draftRevision.current = 0;
    savedDefinitionRef.current = null;

    void Promise.all([
      apiRequest<{ tenant: { id: string; name: string }; role: WorkspaceRole }>("/api/v1/tenant"),
      apiRequest<{ form: SurveyForm }>(`/api/v1/tenant/forms/${encodeURIComponent(formId)}`),
    ]).then(([tenantPayload, formPayload]) => {
      if (currentRequest !== requestId.current) return;
      setRole(tenantPayload.role);
      applyForm(formPayload.form, true);
    }).catch((requestError: unknown) => {
      if (currentRequest !== requestId.current) return;
      loadedFormId.current = formId;
      setLoadedFormKey(formId);
      setError(getErrorMessage(requestError));
    }).finally(() => {
      if (currentRequest === requestId.current) setIsLoading(false);
    });

    return () => {
      requestId.current += 1;
    };
  }, [applyForm, formId]);

  const isDirty = useMemo(
    () => !sameDefinition(draftState, savedDefinition),
    [draftState, savedDefinition],
  );

  const persistDraft = useCallback(async (
    definition: SurveyDefinition,
    revision: number,
    currentRequest: number,
  ): Promise<SurveyForm> => {
    const payload = await putJson<{ form: SurveyForm }>(
      `/api/v1/tenant/forms/${encodeURIComponent(formId)}`,
      { definition },
    );
    if (currentRequest === requestId.current) {
      applyForm(payload.form, revision === draftRevision.current);
    }
    return payload.form;
  }, [applyForm, formId]);

  const save = useCallback(async (): Promise<boolean> => {
    const definition = draftRef.current;
    if (loadedFormId.current !== formId || !definition || !canWrite(role) || mutationInProgress.current) return false;
    if (sameDefinition(definition, savedDefinitionRef.current)) return false;
    const currentRequest = requestId.current;
    const revision = draftRevision.current;
    mutationInProgress.current = true;
    setIsSaving(true);
    setError(null);
    setMessage(null);
    setFieldErrors({});
    try {
      await persistDraft(definition, revision, currentRequest);
      if (currentRequest !== requestId.current) return false;
      if (revision === draftRevision.current) setMessage("Borrador guardado.");
      return true;
    } catch (requestError) {
      if (currentRequest !== requestId.current) return false;
      setError(getErrorMessage(requestError));
      setFieldErrors(getFieldErrors(requestError));
      return false;
    } finally {
      if (currentRequest === requestId.current) {
        mutationInProgress.current = false;
        setIsSaving(false);
      }
    }
  }, [formId, persistDraft, role]);

  const publish = useCallback(async (): Promise<boolean> => {
    const definition = draftRef.current;
    if (loadedFormId.current !== formId || !definition || !canWrite(role) || mutationInProgress.current) return false;
    const currentRequest = requestId.current;
    const revision = draftRevision.current;
    mutationInProgress.current = true;
    setIsPublishing(true);
    setError(null);
    setMessage(null);
    setFieldErrors({});
    try {
      if (!sameDefinition(definition, savedDefinitionRef.current)) {
        await persistDraft(definition, revision, currentRequest);
      }
      if (currentRequest !== requestId.current) return false;
      if (revision !== draftRevision.current) {
        return false;
      }
      const payload = await apiRequest<{ form: SurveyForm }>(
        `/api/v1/tenant/forms/${encodeURIComponent(formId)}/publish`,
        {},
      );
      if (currentRequest !== requestId.current) return false;
      applyForm(payload.form, revision === draftRevision.current);
      setMessage("Encuesta publicada.");
      return true;
    } catch (requestError) {
      if (currentRequest !== requestId.current) return false;
      setError(getErrorMessage(requestError));
      setFieldErrors(getFieldErrors(requestError));
      return false;
    } finally {
      if (currentRequest === requestId.current) {
        mutationInProgress.current = false;
        setIsPublishing(false);
      }
    }
  }, [applyForm, formId, persistDraft, role]);

  const addQuestion = useCallback((type: QuestionType) => {
    if (mutationInProgress.current) return;
    setDraft((current) => {
      if (!current || current.questions.length >= SURVEY_LIMITS.questions) return current;
      return { ...current, questions: [...current.questions, createQuestion(type)] };
    });
  }, [setDraft]);

  const updateQuestion = useCallback((id: string, patch: Partial<SurveyQuestion>) => {
    if (mutationInProgress.current) return;
    setDraft((current) => {
      if (!current) return current;
      return {
        ...current,
        questions: current.questions.map((question) => {
          if (question.id !== id || (patch.type && patch.type !== question.type)) return question;
          const nextPatch = { ...patch };
          delete nextPatch.type;

          if (patch.metric !== undefined) {
            const validMetric =
              (patch.metric === "SATISFACTION" && question.type === "RATING") ||
              (patch.metric === "RECOMMENDATION" && question.type === "SCALE");
            if (!validMetric) delete nextPatch.metric;
          }

          const nextQuestion = { ...question, ...nextPatch };
          if (question.type === "RATING") {
            nextQuestion.min = 1;
            nextQuestion.max = 5;
          } else if (question.type === "SCALE" && nextQuestion.metric === "RECOMMENDATION") {
            nextQuestion.min = 0;
            nextQuestion.max = 10;
          } else if (question.type === "SCALE") {
            const nextRange = normalizeScaleRange(nextQuestion.min ?? 0, nextQuestion.max ?? 10, patch);
            nextQuestion.min = nextRange.min;
            nextQuestion.max = nextRange.max;
          }
          return nextQuestion;
        }),
      };
    });
  }, [setDraft]);

  const removeQuestion = useCallback((id: string) => {
    if (mutationInProgress.current) return;
    setDraft((current) => current
      ? { ...current, questions: current.questions.filter((question) => question.id !== id) }
      : current);
  }, [setDraft]);

  const moveQuestion = useCallback((id: string, delta: number) => {
    if (mutationInProgress.current) return;
    setDraft((current) => {
      if (!current) return current;
      const from = current.questions.findIndex((question) => question.id === id);
      const to = from + delta;
      if (from < 0 || to < 0 || to >= current.questions.length) return current;
      const questions = [...current.questions];
      const [question] = questions.splice(from, 1);
      questions.splice(to, 0, question);
      return { ...current, questions };
    });
  }, [setDraft]);

  const addOption = useCallback((questionId: string) => {
    if (mutationInProgress.current) return;
    setDraft((current) => current ? {
      ...current,
      questions: current.questions.map((question) => {
        if (question.id !== questionId || question.type !== "SINGLE_CHOICE") return question;
        const options = question.options ?? [];
        if (options.length >= SURVEY_LIMITS.options) return question;
        return {
          ...question,
          options: [...options, { id: crypto.randomUUID(), label: `Opción ${options.length + 1}` }],
        };
      }),
    } : current);
  }, [setDraft]);

  const updateOption = useCallback((questionId: string, optionId: string, label: string) => {
    if (mutationInProgress.current) return;
    setDraft((current) => current ? {
      ...current,
      questions: current.questions.map((question) => question.id === questionId && question.type === "SINGLE_CHOICE"
        ? { ...question, options: (question.options ?? []).map((option) => option.id === optionId ? { ...option, label } : option) }
        : question),
    } : current);
  }, [setDraft]);

  const removeOption = useCallback((questionId: string, optionId: string) => {
    if (mutationInProgress.current) return;
    setDraft((current) => current ? {
      ...current,
      questions: current.questions.map((question) => question.id === questionId && question.type === "SINGLE_CHOICE"
        ? { ...question, options: (question.options ?? []).filter((option) => option.id !== optionId) }
        : question),
    } : current);
  }, [setDraft]);

  return {
    form: loadedFormKey === formId ? form : null,
    draft: loadedFormKey === formId ? draftState : null,
    setDraft,
    role: loadedFormKey === formId ? role : null,
    isLoading: isLoading || loadedFormKey !== formId,
    isSaving,
    isPublishing,
    isDirty,
    error: loadedFormKey === formId ? error : null,
    message: loadedFormKey === formId ? message : null,
    fieldErrors: loadedFormKey === formId ? fieldErrors : {},
    save,
    publish,
    addQuestion,
    updateQuestion,
    removeQuestion,
    moveQuestion,
    addOption,
    updateOption,
    removeOption,
  };
}

export function useNfcTags() {
  const [forms, setForms] = useState<SurveyForm[]>([]);
  const [activeFormId, setActiveFormId] = useState<string | null>(null);
  const [tags, setTags] = useState<SurveyTag[]>([]);
  const [role, setRole] = useState<WorkspaceRole | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isCreating, setIsCreating] = useState(false);
  const [activatingFormId, setActivatingFormId] = useState<string | null>(null);
  const [busyTagId, setBusyTagId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const requestId = useRef(0);
  const creatingRef = useRef(false);
  const activatingRef = useRef(false);
  const busyTagRef = useRef<string | null>(null);

  const load = useCallback(async () => {
    const currentRequest = ++requestId.current;
    try {
      const [tenantPayload, formsPayload, tagsPayload] = await Promise.all([
        apiRequest<{ tenant: { id: string; name: string }; role: WorkspaceRole }>("/api/v1/tenant"),
        apiRequest<{ forms: SurveyForm[]; activeFormId: string | null }>("/api/v1/tenant/forms"),
        apiRequest<{ tags: SurveyTag[] }>("/api/v1/tenant/nfc-tags"),
      ]);
      if (currentRequest !== requestId.current) return;
      setRole(tenantPayload.role);
      setForms(formsPayload.forms);
      setActiveFormId(formsPayload.activeFormId);
      setTags(tagsPayload.tags);
    } catch (requestError) {
      if (currentRequest !== requestId.current) return;
      setError(getErrorMessage(requestError));
      setRole(null);
      setForms([]);
      setActiveFormId(null);
      setTags([]);
    } finally {
      if (currentRequest === requestId.current) setIsLoading(false);
    }
  }, []);

  const refresh = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    await load();
  }, [load]);

  useEffect(() => {
    let active = true;
    queueMicrotask(() => {
      if (active) void load();
    });
    return () => {
      active = false;
      requestId.current += 1;
    };
  }, [load]);

  const createTag = useCallback(async (): Promise<void> => {
    if (!canWrite(role) || !activeFormId || creatingRef.current || activatingRef.current) return;
    creatingRef.current = true;
    setIsCreating(true);
    setError(null);
    setMessage(null);
    try {
      await apiRequest<{ tag: SurveyTag }>("/api/v1/tenant/nfc-tags", { formId: activeFormId });
      setMessage("Enlace y código QR creados.");
      await refresh();
    } catch (requestError) {
      setError(getErrorMessage(requestError));
    } finally {
      creatingRef.current = false;
      setIsCreating(false);
    }
  }, [activeFormId, refresh, role]);

  const activateForm = useCallback(async (formId: string): Promise<void> => {
    if (!canWrite(role) || activatingRef.current || !forms.some((form) => form.id === formId && form.status === "PUBLISHED" && form.latestVersion)) return;
    activatingRef.current = true;
    setActivatingFormId(formId);
    setError(null);
    setMessage(null);
    try {
      const payload = await apiRequest<{ activeFormId: string | null }>(
        `/api/v1/tenant/forms/${encodeURIComponent(formId)}/activate`,
        {},
      );
      setActiveFormId(payload.activeFormId);
      setMessage("Encuesta activa actualizada.");
      await refresh();
    } catch (requestError) {
      setError(getErrorMessage(requestError));
    } finally {
      activatingRef.current = false;
      setActivatingFormId(null);
    }
  }, [forms, refresh, role]);

  const setTagActive = useCallback(async (id: string, active: boolean): Promise<void> => {
    if (!canWrite(role) || busyTagRef.current) return;
    busyTagRef.current = id;
    setBusyTagId(id);
    setError(null);
    setMessage(null);
    try {
      const payload = await patchJson<{ tag: SurveyTag }>(
        `/api/v1/tenant/nfc-tags/${encodeURIComponent(id)}`,
        { active },
      );
      setTags((current) => current.map((tag) => tag.id === id ? payload.tag : tag));
      setMessage(active ? "Enlace activado." : "Enlace pausado.");
    } catch (requestError) {
      setError(getErrorMessage(requestError));
    } finally {
      busyTagRef.current = null;
      setBusyTagId(null);
    }
  }, [role]);

  return { forms, activeFormId, tags, role, isLoading, isCreating, activatingFormId, busyTagId, error, message, createTag, activateForm, setTagActive };
}

export function usePublicSurvey(token: string) {
  const [scopeToken, setScopeToken] = useState(token);
  const [loadedTokenKey, setLoadedTokenKey] = useState<string | null>(null);
  const [survey, setSurvey] = useState<PublicSurvey | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isSubmitted, setIsSubmitted] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [answers, setAnswers] = useState<SurveyAnswers>({});
  const [requiresReload, setRequiresReload] = useState(false);
  const loadedToken = useRef<string | null>(null);
  const requestId = useRef(0);
  const submissionInProgress = useRef(false);

  if (scopeToken !== token) {
    setScopeToken(token);
    setLoadedTokenKey(null);
    setSurvey(null);
    setAnswers({});
    setIsSubmitted(false);
    setIsSubmitting(false);
    setRequiresReload(false);
    setError(null);
    setFieldErrors({});
    setIsLoading(true);
  }

  useEffect(() => {
    const currentRequest = ++requestId.current;
    submissionInProgress.current = false;
    loadedToken.current = null;

    void apiRequest<{ survey: PublicSurvey }>(`/api/v1/public/tags/${encodeURIComponent(token)}`)
      .then((payload) => {
        if (currentRequest === requestId.current) {
          loadedToken.current = token;
          setLoadedTokenKey(token);
          setSurvey(payload.survey);
        }
      })
      .catch((requestError: unknown) => {
        if (currentRequest === requestId.current) {
          loadedToken.current = token;
          setLoadedTokenKey(token);
          setError(getErrorMessage(requestError));
        }
      })
      .finally(() => {
        if (currentRequest === requestId.current) setIsLoading(false);
      });

    return () => {
      requestId.current += 1;
    };
  }, [token]);

  const setAnswer = useCallback((id: string, value: SurveyAnswer) => {
    if (loadedToken.current !== token || submissionInProgress.current || requiresReload) return;
    setAnswers((current) => ({ ...current, [id]: value }));
    setFieldErrors((current) => {
      if (!(id in current)) return current;
      const next = { ...current };
      delete next[id];
      return next;
    });
    setError(null);
  }, [requiresReload, token]);

  const submit = useCallback(async (): Promise<void> => {
    if (loadedToken.current !== token || !survey || submissionInProgress.current || requiresReload) return;
    const currentRequest = requestId.current;
    submissionInProgress.current = true;
    setIsSubmitting(true);
    setError(null);
    setFieldErrors({});
    try {
      await apiRequest<{ message: string }>(
        `/api/v1/public/tags/${encodeURIComponent(token)}/responses`,
        { snapshotToken: survey.snapshotToken, versionId: survey.versionId, answers },
      );
      if (currentRequest !== requestId.current) return;
      setIsSubmitted(true);
    } catch (requestError) {
      if (currentRequest !== requestId.current) return;
      setError(getErrorMessage(requestError));
      setFieldErrors(getFieldErrors(requestError));
      if (requestError instanceof SurveyApiError && requestError.status === 409 && ["VERSION_CHANGED", "SNAPSHOT_EXPIRED", "SNAPSHOT_INVALID"].includes(requestError.code ?? "")) {
        setRequiresReload(true);
      }
    } finally {
      if (currentRequest === requestId.current) {
        submissionInProgress.current = false;
        setIsSubmitting(false);
      }
    }
  }, [answers, requiresReload, survey, token]);

  return {
    survey: loadedTokenKey === token ? survey : null,
    isLoading: isLoading || loadedTokenKey !== token,
    isSubmitting: loadedTokenKey === token && isSubmitting,
    isSubmitted: loadedTokenKey === token && isSubmitted,
    error: loadedTokenKey === token ? error : null,
    fieldErrors: loadedTokenKey === token ? fieldErrors : {},
    answers: loadedTokenKey === token ? answers : {},
    setAnswer,
    submit,
    requiresReload: loadedTokenKey === token && requiresReload,
  };
}

function createQuestion(type: QuestionType): SurveyQuestion {
  const id = crypto.randomUUID();
  switch (type) {
    case "RATING":
      return { id, type, label: "¿Cómo calificarías tu experiencia?", required: true, min: 1, max: 5 };
    case "SCALE":
      return { id, type, label: "¿Qué puntaje le darías?", required: true, min: 0, max: 10 };
    case "TEXT":
      return { id, type, label: "¿Qué te gustaría compartir?", required: false };
    case "SINGLE_CHOICE":
      return {
        id,
        type,
        label: "Elige una opción",
        required: true,
        options: [
          { id: crypto.randomUUID(), label: "Opción 1" },
          { id: crypto.randomUUID(), label: "Opción 2" },
        ],
      };
    case "YES_NO":
      return { id, type, label: "¿La atención fue clara?", required: true };
  }
}

function normalizeScaleRange(minimum: number, maximum: number, patch: Partial<SurveyQuestion>) {
  let min = clampInteger(minimum, SURVEY_LIMITS.scaleMin, SURVEY_LIMITS.scaleMax);
  let max = clampInteger(maximum, SURVEY_LIMITS.scaleMin, SURVEY_LIMITS.scaleMax);
  if (min >= max) {
    if (patch.max !== undefined) {
      if (max === SURVEY_LIMITS.scaleMin) {
        max = SURVEY_LIMITS.scaleMin + 1;
        min = SURVEY_LIMITS.scaleMin;
      } else {
        min = max - 1;
      }
    } else {
      if (min === SURVEY_LIMITS.scaleMax) {
        min = SURVEY_LIMITS.scaleMax - 1;
        max = SURVEY_LIMITS.scaleMax;
      } else {
        max = min + 1;
      }
    }
  }
  return { min, max };
}

function canWrite(role: WorkspaceRole | null): boolean {
  return role === "OWNER" || role === "ADMIN";
}

function clampInteger(value: number, minimum: number, maximum: number): number {
  if (!Number.isFinite(value)) return minimum;
  return Math.max(minimum, Math.min(maximum, Math.trunc(value)));
}

function sameDefinition(left: SurveyDefinition | null, right: SurveyDefinition | null): boolean {
  return JSON.stringify(left) === JSON.stringify(right);
}

function getFieldErrors(error: unknown): Record<string, string> {
  return error instanceof SurveyApiError ? error.fieldErrors : {};
}

function getErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "No se pudo completar la solicitud.";
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
