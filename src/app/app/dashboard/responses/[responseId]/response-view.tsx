"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import type { SurveyAnswer, SurveyQuestion } from "../../../../../lib/survey-contract";
import { useDashboardResponse } from "../../../../../lib/use-results";
import { Icon, LoadingState, Notice, WorkspaceRecovery } from "../../workspace-ui";

const dateFormat = new Intl.DateTimeFormat("es-GT", { day: "numeric", month: "long", year: "numeric", hour: "numeric", minute: "2-digit", timeZone: "America/Guatemala" });

function Answer({ question, value }: { question: SurveyQuestion; value: SurveyAnswer | undefined }) {
  if (value === undefined || value === "") return <p className="historical-answer-omitted">Sin respuesta</p>;
  if (question.type === "SINGLE_CHOICE") return <p>{question.options?.find((option) => option.id === value)?.label ?? String(value)}</p>;
  if (typeof value === "boolean") return <p>{value ? "Sí" : "No"}</p>;
  if (typeof value === "number") return <p className="historical-answer-number">{value}<span>{question.type === "RATING" ? `de ${question.max ?? 5}` : `Escala de ${question.min ?? 0} a ${question.max ?? 10}`}</span></p>;
  return <p className="historical-answer-text">{value}</p>;
}

export function HistoricalResponse({ responseId }: { responseId: string }) {
  const router = useRouter();
  const query = useSearchParams().toString();
  const params = new URLSearchParams(query);
  const tenantId = params.get("tenantId") ?? "";
  const workspace = useDashboardResponse(responseId, tenantId);
  const data = workspace.data;
  const response = data?.response;
  const [activeTenantId, setActiveTenantId] = useState<string | null | undefined>(undefined);
  const [isDeleting, setIsDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const accessError = workspace.status === 401 || workspace.status === 403 || workspace.status === 409;
  const backParams = new URLSearchParams(query);
  if (backParams.has("all")) backParams.delete("tenantId");
  const backQuery = backParams.toString();
  const backHref = backQuery ? `/app/dashboard?${backQuery}` : "/app/dashboard";
  const canDelete = Boolean(
    response
    && data
    && activeTenantId === data.tenant.id
    && response.tenantId === data.tenant.id
    && (data.role === "OWNER" || data.role === "ADMIN"),
  );

  useEffect(() => {
    const controller = new AbortController();
    void fetch("/api/v1/me/tenants", { cache: "no-store", signal: controller.signal })
      .then(async (result) => {
        const payload = await result.json() as { activeTenantId?: string | null };
        if (!controller.signal.aborted) setActiveTenantId(result.ok ? payload.activeTenantId ?? null : null);
      })
      .catch(() => {
        if (!controller.signal.aborted) setActiveTenantId(null);
      });
    return () => controller.abort();
  }, []);

  async function deleteResponse() {
    if (!response || !canDelete || isDeleting) return;
    if (!window.confirm("¿Eliminar esta respuesta de forma permanente? Esta acción no se puede deshacer.")) return;

    setDeleteError(null);
    setIsDeleting(true);
    try {
      const result = await fetch(`/api/v1/tenant/results/${encodeURIComponent(response.id)}?tenantId=${encodeURIComponent(response.tenantId)}`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: "{}",
      });
      const payload = await result.json().catch(() => null) as { message?: unknown } | null;
      if (!result.ok) {
        throw new Error(typeof payload?.message === "string" ? payload.message : "No se pudo eliminar la respuesta.");
      }
      router.replace(backHref);
    } catch (caught) {
      setDeleteError(caught instanceof Error ? caught.message : "No se pudo eliminar la respuesta.");
    } finally {
      setIsDeleting(false);
    }
  }

  return (
    <>
      <Link className="back-link" href={backQuery ? `/app/dashboard?${backQuery}` : "/app/dashboard"}><Icon name="left" />Volver a resultados</Link>
      <div className="page-heading"><div><h1>Respuesta</h1>{data && <p>{data.tenant.name}</p>}</div>{response && <span className="ui-badge">Versión {response.versionNumber}</span>}</div>
      <Notice error={workspace.error ?? deleteError} />
      {workspace.isLoading ? <LoadingState label="Cargando respuesta…" /> : !response ? <>{accessError ? <WorkspaceRecovery /> : workspace.status === 404 ? <div className="results-empty"><h2>Respuesta no disponible</h2><p>Vuelve a resultados para consultar las respuestas de tu negocio.</p></div> : <button className="ui-button ui-secondary" onClick={workspace.refresh} type="button">Volver a intentar</button>}</> : <article className="historical-response">
        <header className="historical-response-header"><h2>{response.definition.title}</h2><p><time dateTime={response.submittedAt}>{dateFormat.format(new Date(response.submittedAt))}</time> · Guatemala</p></header>
        <ol className="historical-answer-list">{response.definition.questions.map((question) => <li key={question.id}><h3>{question.label}</h3><Answer question={question} value={response.answers[question.id]} /></li>)}</ol>
        <p className="historical-response-note">Preguntas y opciones de la versión que recibió la persona.</p>
      </article>}
      {canDelete && <div aria-busy={isDeleting} className="historical-response-actions"><button className="ui-button ui-secondary response-delete-button" disabled={isDeleting} onClick={() => void deleteResponse()} type="button"><Icon name="trash" />{isDeleting ? "Eliminando respuesta…" : "Eliminar respuesta"}</button></div>}
    </>
  );
}
