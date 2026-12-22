"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import type { MetricIdentity, RecommendationResult, ResultsBusiness, ResultsFilters, ResultsWorkspace, SatisfactionResult } from "../../../lib/results-contract";
import { useDashboardResults } from "../../../lib/use-results";
import { SelectItem, SelectList, SelectPopup, SelectPortal, SelectPositioner, SelectRoot, SelectTrigger, SelectValue } from "../../../components/ui/select";
import { Icon, LoadingState, Notice, WorkspaceRecovery } from "./workspace-ui";

const number = new Intl.NumberFormat("es-GT");
const decimal = new Intl.NumberFormat("es-GT", { maximumFractionDigits: 1 });
const dayFormat = new Intl.DateTimeFormat("es-GT", { day: "numeric", month: "short", timeZone: "UTC" });
const dateFormat = new Intl.DateTimeFormat("es-GT", { day: "numeric", month: "short", year: "numeric", timeZone: "America/Guatemala" });
const timeFormat = new Intl.DateTimeFormat("es-GT", { hour: "numeric", minute: "2-digit", timeZone: "America/Guatemala" });

function formatDay(date: string) {
  return dayFormat.format(new Date(`${date}T12:00:00Z`));
}

function dashboardHref(filters: ResultsFilters, page = 1, tenantId: string | null = null, all = false) {
  const query = new URLSearchParams({ from: filters.from, to: filters.to, page: String(page) });
  if (filters.formId) query.set("formId", filters.formId);
  if (tenantId) query.set("tenantId", tenantId);
  if (all) query.set("all", "1");
  return `/app/dashboard?${query}`;
}

function ResultsFiltersForm({ data, query }: { data: ResultsWorkspace | null; query: string }) {
  const params = new URLSearchParams(query);
  const formId = data?.filters.formId ?? params.get("formId") ?? "";
  const from = data?.filters.from ?? params.get("from") ?? "";
  const to = data?.filters.to ?? params.get("to") ?? "";
  const tenantId = params.get("tenantId") ?? "";

  return (
    <form action="/app/dashboard" className="results-filters" key={`${formId}-${from}-${to}`} method="get">
      {tenantId && <input name="tenantId" type="hidden" value={tenantId} />}
      {params.has("all") && <input name="all" type="hidden" value="1" />}
      <label className="ui-field" htmlFor="results-form">Encuesta
        <SelectRoot defaultValue={formId || null} items={[
          { value: null, label: "Todas las encuestas" },
          ...(!data && formId ? [{ value: formId, label: "Encuesta seleccionada" }] : []),
          ...(data?.forms.map((form) => ({ value: form.id, label: `${form.title} · ${form.tenantName}` })) ?? []),
        ]} name="formId">
          <SelectTrigger id="results-form"><SelectValue placeholder="Todas las encuestas" /></SelectTrigger>
          <SelectPortal>
            <SelectPositioner sideOffset={4}>
              <SelectPopup>
                <SelectList>
                  <SelectItem value={null}>Todas las encuestas</SelectItem>
                  {!data && formId && <SelectItem value={formId}>Encuesta seleccionada</SelectItem>}
                  {data?.forms.map((form) => <SelectItem key={form.id} value={form.id}>{form.title} · {form.tenantName}</SelectItem>)}
                </SelectList>
              </SelectPopup>
            </SelectPositioner>
          </SelectPortal>
        </SelectRoot>
      </label>
      <label className="ui-field" htmlFor="results-from">Desde<input className="ui-input" defaultValue={from} id="results-from" name="from" required type="date" /></label>
      <label className="ui-field" htmlFor="results-to">Hasta<input className="ui-input" defaultValue={to} id="results-to" name="to" required type="date" /></label>
      <button className="ui-button ui-primary" type="submit">Aplicar filtros</button>
      <Link className="ui-text-button" href="/app/dashboard">Últimos 30 días</Link>
    </form>
  );
}

function DailyTrend({ daily, total }: { daily: ResultsWorkspace["summary"]["daily"]; total: number }) {
  const max = Math.max(1, ...daily.map((day) => day.count));
  const step = 640 / Math.max(1, daily.length);
  const middle = Math.floor((daily.length - 1) / 2);

  return (
    <div className="results-trend">
      <figure>
        <figcaption>Respuestas por día</figcaption>
        {total === 0 ? <p className="results-trend-empty">Sin datos</p> : <>
          <div aria-hidden="true" className="results-chart-scale"><span>{number.format(max)}</span><span>0</span></div>
          <svg aria-hidden="true" className="results-chart" preserveAspectRatio="none" viewBox="0 0 640 136">
            <path className="results-chart-grid" d="M0 8H640M0 68H640M0 128H640" />
            {daily.map((day, index) => <rect className="results-chart-bar" height={120 * day.count / max} key={day.date} rx={Math.min(2, step / 4)} width={Math.max(0.2, step * 0.68)} x={index * step + step * 0.16} y={128 - 120 * day.count / max}><title>{formatDay(day.date)}: {number.format(day.count)}</title></rect>)}
          </svg>
          <div aria-hidden="true" className="results-chart-dates"><span>{daily[0] && formatDay(daily[0].date)}</span>{daily.length > 2 && <span>{formatDay(daily[middle].date)}</span>}<span>{daily.length > 1 && formatDay(daily[daily.length - 1].date)}</span></div>
        </>}
      </figure>
      {daily.length > 0 && <details className="results-daily-details"><summary>Ver datos por día</summary><div className="results-daily-table"><table><caption className="sr-only">Respuestas por día, hora de Guatemala</caption><thead><tr><th scope="col">Fecha</th><th scope="col">Respuestas</th></tr></thead><tbody>{daily.map((day) => <tr key={day.date}><th scope="row"><time dateTime={day.date}>{dateFormat.format(new Date(`${day.date}T12:00:00Z`))}</time></th><td>{number.format(day.count)}</td></tr>)}</tbody></table></div></details>}
    </div>
  );
}

function MetricHeading({ metric }: { metric: MetricIdentity }) {
  return <div className="result-metric-heading"><h3>{metric.questionLabel}</h3><p>{metric.formTitle}<span aria-hidden="true"> · </span>{metric.versionNumbers.length === 1 ? "Versión" : "Versiones"} {metric.versionNumbers.join(", ")}<span aria-hidden="true"> · </span>Escala {metric.min}–{metric.max}</p></div>;
}

function SatisfactionMetric({ metric }: { metric: SatisfactionResult }) {
  return (
    <article className="result-metric">
      <MetricHeading metric={metric} />
      <div className="result-score"><strong>{metric.average === null ? "Sin datos" : decimal.format(metric.average)}</strong>{metric.average !== null && <span>de {metric.max}</span>}</div>
      <p className="result-sample">{number.format(metric.count)} {metric.count === 1 ? "respuesta válida" : "respuestas válidas"}</p>
      <table className="result-distribution"><caption className="sr-only">Distribución de {metric.questionLabel}</caption><thead className="sr-only"><tr><th scope="col">Calificación</th><th scope="col">Distribución</th><th scope="col">Respuestas</th></tr></thead><tbody>{metric.distribution.map((bucket) => <tr key={bucket.value}><th scope="row">{bucket.value}<span className="sr-only"> de {metric.max}</span></th><td><span aria-hidden="true" className="result-distribution-track"><span style={{ width: `${bucket.percentage}%` }} /></span></td><td>{number.format(bucket.count)} <span>({decimal.format(bucket.percentage)} %)</span></td></tr>)}</tbody></table>
    </article>
  );
}

function RecommendationMetric({ metric }: { metric: RecommendationResult }) {
  const segments = [
    { key: "detractors", label: "Detractores", range: "0–6", data: metric.detractors },
    { key: "passives", label: "Pasivos", range: "7–8", data: metric.passives },
    { key: "promoters", label: "Promotores", range: "9–10", data: metric.promoters },
  ];

  return (
    <article className="result-metric">
      <MetricHeading metric={metric} />
      <div className="result-score"><strong>{metric.nps === null ? "Sin datos" : `${metric.nps > 0 ? "+" : ""}${decimal.format(metric.nps)}`}</strong>{metric.nps !== null && <span>NPS</span>}</div>
      <p className="result-sample">{number.format(metric.count)} {metric.count === 1 ? "respuesta válida" : "respuestas válidas"}</p>
      <div aria-hidden="true" className="result-nps-bar">{segments.map((segment) => <span className={`result-nps-${segment.key}`} key={segment.key} style={{ width: `${segment.data.percentage}%` }} />)}</div>
      <dl className="result-nps-legend">{segments.map((segment) => <div key={segment.key}><dt><i aria-hidden="true" className={`result-nps-${segment.key}`} />{segment.label} <span>({segment.range})</span></dt><dd>{decimal.format(segment.data.percentage)} % <span>· {number.format(segment.data.count)}</span></dd></div>)}</dl>
    </article>
  );
}

function ResponsesList({ data }: { data: ResultsWorkspace }) {
  const { responses, filters } = data;
  const isAllBusinesses = data.tenant === null;
  const tenantId = data.tenant?.id ?? null;
  const query = dashboardHref(filters, responses.page, tenantId, isAllBusinesses).split("?")[1];

  return (
    <section aria-labelledby="responses-title" className="results-section">
      <div className="section-heading"><h2 id="responses-title">Respuestas recientes</h2><span>{number.format(responses.totalItems)} en total</span></div>
      {responses.items.length === 0 ? <div className="results-empty"><h3>Sin respuestas</h3><p>Prueba con otra encuesta o amplía las fechas.</p></div> : <>
        {data.businesses.map((business) => business.responses.length > 0 && <div className="results-response-group" key={business.tenant.id}><h3>{business.tenant.name}</h3><div className="results-response-table"><table><caption className="sr-only">Respuestas de {business.tenant.name}</caption><thead><tr><th scope="col">Encuesta</th><th scope="col">Recibida · Guatemala</th></tr></thead><tbody>{business.responses.map((response) => {
          const responseParams = new URLSearchParams(query);
          responseParams.set("tenantId", response.tenantId);
          if (isAllBusinesses) responseParams.set("all", "1");
          return <tr key={response.id}><td><Link className="result-response-link" href={`/app/dashboard/responses/${encodeURIComponent(response.id)}?${responseParams}`}><span>{response.formTitle}</span><Icon name="right" /><span className="sr-only">Ver respuesta del {dateFormat.format(new Date(response.submittedAt))} a las {timeFormat.format(new Date(response.submittedAt))}</span></Link><span className="result-response-version">Versión {response.versionNumber}</span></td><td><time dateTime={response.submittedAt}>{dateFormat.format(new Date(response.submittedAt))}<span>{timeFormat.format(new Date(response.submittedAt))}</span></time></td></tr>;
        })}</tbody></table></div></div>)}
        <nav aria-label="Páginas de respuestas" className="results-pagination">{responses.page > 1 ? <Link className="ui-button ui-secondary" href={dashboardHref(filters, responses.page - 1, tenantId, isAllBusinesses)}><Icon name="left" />Anterior</Link> : <span aria-disabled="true" className="ui-button ui-secondary"><Icon name="left" />Anterior</span>}<span>Página {number.format(responses.page)} de {number.format(responses.totalPages)}</span>{responses.page < responses.totalPages ? <Link className="ui-button ui-secondary" href={dashboardHref(filters, responses.page + 1, tenantId, isAllBusinesses)}>Siguiente<Icon name="right" /></Link> : <span aria-disabled="true" className="ui-button ui-secondary">Siguiente<Icon name="right" /></span>}</nav>
      </>}
    </section>
  );
}

function BusinessResults({ business, data }: { business: ResultsBusiness; data: ResultsWorkspace }) {
  const { summary } = business;
  return (
    <section aria-labelledby={`business-${business.tenant.id}`} className="tenant-results-group">
      <div className="section-heading"><h2 id={`business-${business.tenant.id}`}>{business.tenant.name}</h2></div>
      <section aria-label={`Resumen de ${business.tenant.name}`} className="results-overview">
        <div className="results-total"><h3>Respuestas recibidas</h3><p>{number.format(summary.totalResponses)}</p><span>{formatDay(data.filters.from)} — {formatDay(data.filters.to)}</span></div>
        <DailyTrend daily={summary.daily} total={summary.totalResponses} />
      </section>
      <section aria-label={`Satisfacción de ${business.tenant.name}`} className="results-section">
        <div className="section-heading"><h3>Satisfacción</h3></div>
        {summary.satisfaction.length ? <div className="result-metrics">{summary.satisfaction.map((metric) => <SatisfactionMetric key={metric.key} metric={metric} />)}</div> : <div className="results-empty"><h3>Sin datos</h3><p>No hay preguntas de satisfacción en estas encuestas.</p></div>}
      </section>
      <section aria-label={`Recomendación de ${business.tenant.name}`} className="results-section">
        <div className="section-heading"><h3>Recomendación</h3></div>
        {summary.recommendation.length ? <><div className="result-metrics">{summary.recommendation.map((metric) => <RecommendationMetric key={metric.key} metric={metric} />)}</div><p className="results-method">NPS = % de promotores − % de detractores. Rango de −100 a +100.</p></> : <div className="results-empty"><h3>Sin datos</h3><p>No hay preguntas de recomendación en estas encuestas.</p></div>}
      </section>
      {(summary.satisfaction.length > 0 || summary.recommendation.length > 0) && <p className="results-method">Las métricas excluyen las preguntas sin responder. Cada pregunta se calcula por separado; las versiones con la misma escala se combinan.</p>}
    </section>
  );
}

export function DashboardResults() {
  const query = useSearchParams().toString();
  const workspace = useDashboardResults(query);
  const data = workspace.data;
  const accessError = workspace.status === 401 || workspace.status === 403 || workspace.status === 409;

  return (
    <>
      <div className="page-heading"><div><h1>Resultados</h1><p>{data?.tenant?.name ?? "Todos los negocios"}</p></div></div>
      <Notice error={workspace.error} />
      {workspace.isLoading ? <LoadingState label="Cargando resultados…" /> : !data ? <>{!accessError && <><ResultsFiltersForm data={null} query={query} /><button className="ui-button ui-secondary" onClick={workspace.refresh} type="button">Volver a intentar</button></>}{accessError && <WorkspaceRecovery />}</> : <>
        <ResultsFiltersForm data={data} query={query} />
        <p className="results-timezone">Fechas en hora de Guatemala · Incluye ambos días</p>
        {data.businesses.length === 0 ? <div className="results-empty"><h2>Sin negocios</h2><p>Tu cuenta no tiene membresías activas.</p></div> : data.businesses.map((business) => <BusinessResults business={business} data={data} key={business.tenant.id} />)}
        <ResponsesList data={data} />
      </>}
    </>
  );
}
