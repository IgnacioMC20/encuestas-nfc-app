import type { ResultsFilters } from "./results-contract";

const DAY_MS = 86_400_000;
export const RESULTS_TIME_ZONE = "America/Guatemala" as const;

function dateInGuatemala(date: Date): string {
  return new Intl.DateTimeFormat("sv-SE", {
    timeZone: RESULTS_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

function isDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value < "1000-01-01") return false;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function addDays(date: string, days: number): string {
  return new Date(new Date(`${date}T00:00:00Z`).getTime() + days * DAY_MS).toISOString().slice(0, 10);
}

export function parseResultsFilters(params: URLSearchParams, now = new Date()): {
  filters: ResultsFilters;
  page: number;
} | null {
  const to = params.get("to") || dateInGuatemala(now);
  if (!isDate(to) || to > "9999-12-30") return null;
  const from = params.get("from") || addDays(to, -29);
  if (!isDate(from) || from > to || (new Date(to).getTime() - new Date(from).getTime()) / DAY_MS > 3660) return null;
  const rawPage = params.get("page") ?? "";
  const parsedPage = /^\d+$/.test(rawPage) ? Number(rawPage) : 1;
  const page = Number.isSafeInteger(parsedPage) && parsedPage > 0 ? parsedPage : 1;
  return { filters: { formId: params.get("formId") || null, from, to, timeZone: RESULTS_TIME_ZONE }, page };
}

export function listDays(from: string, to: string): string[] {
  const days: string[] = [];
  for (let day = from; day <= to; day = addDays(day, 1)) days.push(day);
  return days;
}
