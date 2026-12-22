"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import type { ResponseDetailWorkspace, ResultsWorkspace } from "./results-contract";

type RequestState<T> = {
  key: string;
  data: T | null;
  error: string | null;
  status: number | null;
  isLoading: boolean;
};

function useResultsRequest<T>(url: string) {
  const [revision, setRevision] = useState(0);
  const [scope, setScope] = useState({ url, generation: 0 });
  const [state, setState] = useState<RequestState<T> | null>(null);
  if (scope.url !== url) {
    setScope({ url, generation: scope.generation + 1 });
    setState(null);
  }
  const key = `${url}#${scope.generation}#${revision}`;
  const refresh = useCallback(() => setRevision((current) => current + 1), []);

  useEffect(() => {
    const controller = new AbortController();
    let active = true;

    async function load() {
      try {
        const response = await fetch(url, { cache: "no-store", signal: controller.signal });
        const payload: unknown = await response.json().catch(() => null);
        if (!active) return;
        if (!response.ok) {
          const message = typeof payload === "object" && payload !== null && "message" in payload
            && typeof payload.message === "string" ? payload.message : "No se pudo completar la solicitud.";
          setState({ key, data: null, error: message, status: response.status, isLoading: false });
          return;
        }
        if (payload === null) throw new Error("Respuesta inválida del servidor.");
        setState({ key, data: payload as T, error: null, status: response.status, isLoading: false });
      } catch (error) {
        if (!active) return;
        setState({
          key, data: null, error: error instanceof Error ? error.message : "No se pudo completar la solicitud.",
          status: null, isLoading: false,
        });
      }
    }

    void load();
    return () => {
      active = false;
      controller.abort();
    };
  }, [key, url]);

  useEffect(() => {
    function onPageShow(event: PageTransitionEvent) {
      if (event.persisted) refresh();
    }
    function onVisibilityChange() {
      if (document.visibilityState === "visible") refresh();
    }
    window.addEventListener("pageshow", onPageShow);
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      window.removeEventListener("pageshow", onPageShow);
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [refresh]);

  const current = state?.key === key ? state : null;
  return {
    data: current?.data ?? null,
    error: current?.error ?? null,
    status: current?.status ?? null,
    isLoading: current?.isLoading ?? true,
    refresh,
  };
}

export function useDashboardResults(queryString: string) {
  const router = useRouter();
  const result = useResultsRequest<ResultsWorkspace>(
    `/api/v1/tenant/results${queryString ? `?${queryString}` : ""}`,
  );

  useEffect(() => {
    if (!result.data) return;
    const params = new URLSearchParams(queryString);
    const { filters, responses } = result.data;
    if (filters.formId) params.set("formId", filters.formId);
    else params.delete("formId");
    params.set("from", filters.from);
    params.set("to", filters.to);
    params.set("page", String(responses.page));
    const canonical = params.toString();
    if (canonical !== queryString) router.replace(`/app/dashboard?${canonical}`, { scroll: false });
  }, [queryString, result.data, router]);

  return result;
}

export function useDashboardResponse(responseId: string, tenantId: string) {
  return useResultsRequest<ResponseDetailWorkspace>(
    `/api/v1/tenant/results/${encodeURIComponent(responseId)}?tenantId=${encodeURIComponent(tenantId)}`,
  );
}
