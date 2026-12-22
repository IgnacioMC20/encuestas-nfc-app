"use client";

import { useEffect, useState, type FormEvent } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { SelectItem, SelectList, SelectPopup, SelectPortal, SelectPositioner, SelectRoot, SelectTrigger, SelectValue } from "../../../components/ui/select";

type TenantMembership = { id: string; name: string; slug: string; role: "OWNER" | "ADMIN" | "VIEWER" };

type MembershipResponse = {
  tenants: TenantMembership[];
  activeTenantId: string | null;
  activeTenantUnavailable: boolean;
};

export function TenantSelector() {
  const pathname = usePathname();
  const router = useRouter();
  const params = useSearchParams();
  const [memberships, setMemberships] = useState<TenantMembership[]>([]);
  const [activeTenantId, setActiveTenantId] = useState("");
  const [isLoading, setIsLoading] = useState(true);
  const [isChanging, setIsChanging] = useState(false);
  const [nameDraft, setNameDraft] = useState<{ tenantId: string; value: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const isResultsRoute = pathname === "/app/dashboard" || pathname.startsWith("/app/dashboard/responses/");
  const tenantId = isResultsRoute
    ? params.has("all") ? "" : params.get("tenantId") ?? activeTenantId
    : activeTenantId;
  const selectedMembership = memberships.find((membership) => membership.id === tenantId) ?? null;
  const name = nameDraft?.tenantId === tenantId ? nameDraft.value : selectedMembership?.name ?? "";
  const canRename = activeTenantId === tenantId
    && (selectedMembership?.role === "OWNER" || selectedMembership?.role === "ADMIN");

  useEffect(() => {
    let active = true;
    void fetch("/api/v1/me/tenants", { cache: "no-store" })
      .then(async (response) => {
        const result = await response.json() as MembershipResponse & { message?: string };
        if (!response.ok) throw new Error(result.message ?? "No se pudieron cargar tus negocios.");
        if (!active) return;
        setMemberships(result.tenants);
        setActiveTenantId(result.activeTenantId ?? "");
        if (result.activeTenantUnavailable) setMessage("El negocio seleccionado ya no está disponible.");
      })
      .catch((caught: unknown) => {
        if (active) setError(caught instanceof Error ? caught.message : "No se pudieron cargar tus negocios.");
      })
      .finally(() => { if (active) setIsLoading(false); });
    return () => { active = false; };
  }, []);

  async function handleTenantChange(value: string | null) {
    const selectedId = value ?? "";
    setError(null);
    setMessage(null);
    setIsChanging(true);
    setNameDraft(null);
    try {
      const response = await fetch("/api/v1/me/tenant", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ tenantId: selectedId || null }),
      });
      const result = await response.json() as { message?: string };
      if (!response.ok) throw new Error(result.message ?? "No se pudo cambiar el negocio.");
      setActiveTenantId(selectedId);
      if (isResultsRoute) {
        const next = new URLSearchParams(params.toString());
        next.delete("tenantId");
        next.delete("formId");
        next.delete("all");
        next.set("page", "1");
        if (selectedId) next.set("tenantId", selectedId);
        else next.set("all", "1");
        const query = next.toString();
        router.replace(`/app/dashboard${query ? `?${query}` : ""}`, { scroll: false });
      } else {
        window.location.reload();
      }
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "No se pudo cambiar el negocio.");
    } finally {
      setIsChanging(false);
    }
  }

  async function handleRename(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setMessage(null);
    try {
      const response = await fetch("/api/v1/tenant", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name }),
      });
      const result = await response.json() as { tenant?: { id: string; name: string }; message?: string };
      const updatedTenant = result.tenant;
      if (!response.ok || !updatedTenant) throw new Error(result.message ?? "No se pudo actualizar el nombre.");
      setMemberships((current) => current.map((membership) => membership.id === updatedTenant.id
        ? { ...membership, name: updatedTenant.name }
        : membership));
      setNameDraft({ tenantId: updatedTenant.id, value: updatedTenant.name });
      setMessage("Nombre actualizado.");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "No se pudo actualizar el nombre.");
    }
  }

  return (
    <div className="workspace-tenant-control">
      <label className="workspace-tenant-label" htmlFor="workspace-tenant">Negocio</label>
      <SelectRoot disabled={isLoading || isChanging} items={[
        ...(isResultsRoute ? [{ value: null, label: "Todos los negocios" }] : []),
        ...memberships.map((membership) => ({ value: membership.id, label: membership.name })),
      ]} onValueChange={handleTenantChange} value={tenantId || null}>
        <SelectTrigger aria-label="Negocio activo" className="workspace-tenant-select" id="workspace-tenant">
          <SelectValue placeholder={isResultsRoute ? "Todos los negocios" : "Selecciona un negocio"} />
        </SelectTrigger>
        <SelectPortal>
          <SelectPositioner align="end" sideOffset={4}>
            <SelectPopup>
              <SelectList>
                {isResultsRoute && <SelectItem value={null}>Todos los negocios</SelectItem>}
                {memberships.map((membership) => <SelectItem key={membership.id} value={membership.id}>{membership.name}</SelectItem>)}
              </SelectList>
            </SelectPopup>
          </SelectPositioner>
        </SelectPortal>
      </SelectRoot>
      {canRename && <details className="workspace-tenant-settings">
        <summary aria-label="Editar nombre del negocio">Editar</summary>
        <form onSubmit={handleRename}>
          <label className="ui-field">Nombre del negocio<input autoComplete="organization" className="ui-input" maxLength={100} minLength={2} onChange={(event) => setNameDraft({ tenantId: selectedMembership.id, value: event.currentTarget.value })} required value={name} /></label>
          <button className="ui-button ui-secondary" disabled={name.trim().length < 2 || name.trim().length > 100} type="submit">Guardar</button>
        </form>
      </details>}
      {(error || message) && <span className={error ? "workspace-tenant-error" : "workspace-tenant-message"} role={error ? "alert" : "status"}>{error ?? message}</span>}
    </div>
  );
}
