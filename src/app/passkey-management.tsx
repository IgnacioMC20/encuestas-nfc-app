"use client";

import { startRegistration, type PublicKeyCredentialCreationOptionsJSON } from "@simplewebauthn/browser";
import { useCallback, useEffect, useState, type FormEvent } from "react";

type PasskeySummary = {
  id: string;
  label: string;
  createdAt: string;
  lastUsedAt: string | null;
};

export function PasskeyManagement() {
  const [passkeys, setPasskeys] = useState<PasskeySummary[]>([]);
  const [currentPassword, setCurrentPassword] = useState("");
  const [label, setLabel] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const loadPasskeys = useCallback(async () => {
    setIsLoading(true);
    try {
      const response = await fetch("/api/v1/auth/passkeys", { cache: "no-store" });
      const result = await response.json() as { passkeys?: PasskeySummary[]; message?: string };
      if (!response.ok) {
        setMessage(result.message ?? "No se pudieron cargar las llaves de acceso.");
        return;
      }
      setPasskeys(result.passkeys ?? []);
    } catch {
      setMessage("No se pudieron cargar las llaves de acceso.");
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    let isCurrent = true;
    void fetch("/api/v1/auth/passkeys", { cache: "no-store" })
      .then(async (response) => ({ response, result: await response.json() as { passkeys?: PasskeySummary[]; message?: string } }))
      .then(({ response, result }) => {
        if (!isCurrent) return;
        if (!response.ok) {
          setMessage(result.message ?? "No se pudieron cargar las llaves de acceso.");
          return;
        }
        setPasskeys(result.passkeys ?? []);
      })
      .catch(() => {
        if (isCurrent) setMessage("No se pudieron cargar las llaves de acceso.");
      })
      .finally(() => {
        if (isCurrent) setIsLoading(false);
      });
    return () => { isCurrent = false; };
  }, []);

  async function handleAdd(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage(null);
    setIsSubmitting(true);
    try {
      const optionsResponse = await fetch("/api/v1/auth/passkeys/registration/options", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password: currentPassword }),
      });
      const optionsResult = await optionsResponse.json() as RegistrationOptionsResult;
      if (!optionsResponse.ok || !optionsResult.options || !optionsResult.challengeId) {
        setMessage(optionsResult.message ?? "No se pudo iniciar el registro de la llave.");
        return;
      }

      const credential = await startRegistration({ optionsJSON: optionsResult.options });
      const verifyResponse = await fetch("/api/v1/auth/passkeys/registration/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ challengeId: optionsResult.challengeId, response: credential, label: label.trim() || "Llave de acceso" }),
      });
      const verifyResult = await verifyResponse.json() as { message?: string };
      if (!verifyResponse.ok) {
        setMessage(verifyResult.message ?? "No se pudo guardar la llave de acceso.");
        return;
      }

      setMessage(verifyResult.message ?? "Llave de acceso agregada.");
      setCurrentPassword("");
      setLabel("");
      await loadPasskeys();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "No se pudo registrar la llave de acceso.");
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleRemove(passkeyId: string) {
    setMessage(null);
    if (!currentPassword) {
      setMessage("Escribe tu contraseña actual para quitar una llave.");
      return;
    }
    setIsSubmitting(true);
    try {
      const response = await fetch(`/api/v1/auth/passkeys/${encodeURIComponent(passkeyId)}`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password: currentPassword }),
      });
      const result = await response.json() as { message?: string };
      if (!response.ok) {
        setMessage(result.message ?? "No se pudo quitar la llave de acceso.");
        return;
      }
      setMessage(result.message ?? "Llave de acceso eliminada.");
      setCurrentPassword("");
      await loadPasskeys();
    } catch {
      setMessage("No se pudo quitar la llave de acceso.");
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <section className="mt-8 space-y-7" aria-labelledby="passkeys-heading">
      <div>
        <h2 className="text-xl font-semibold text-ui-ink" id="passkeys-heading">Llaves de acceso</h2>
        <p className="mt-1 text-sm text-ui-muted">Úsalas para iniciar sesión con el bloqueo de tu dispositivo.</p>
      </div>

      <div className="space-y-3">
        {isLoading ? <p className="text-sm text-ui-muted">Cargando…</p> : passkeys.length === 0
          ? <p className="text-sm text-ui-muted">Todavía no has agregado una llave de acceso.</p>
          : passkeys.map((passkey) => (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-ui-line px-4 py-3" key={passkey.id}>
              <div>
                <p className="font-medium text-ui-ink">{passkey.label}</p>
                <p className="text-xs text-ui-muted">Agregada el {formatDate(passkey.createdAt)}</p>
              </div>
              <button
                className="rounded-lg px-3 py-2 text-sm font-semibold text-ui-error-ink underline-offset-4 hover:underline disabled:opacity-60"
                disabled={isSubmitting}
                onClick={() => void handleRemove(passkey.id)}
                type="button"
              >
                Quitar
              </button>
            </div>
          ))}
      </div>

      <form className="space-y-4 border-t border-ui-line pt-6" onSubmit={handleAdd}>
        <h3 className="font-semibold text-ui-ink">Agregar llave</h3>
        <label className="block space-y-2 text-sm font-medium text-ui-label-ink">
          Nombre
          <input
            autoComplete="off"
            className="w-full rounded-xl border border-ui-input-line bg-ui-surface px-4 py-3 text-base font-normal outline-none transition focus:border-ui-accent focus:ring-2 focus:ring-ui-accent/15"
            maxLength={80}
            onChange={(event) => setLabel(event.target.value)}
            placeholder="Ej. Mi teléfono"
            value={label}
          />
        </label>
        <label className="block space-y-2 text-sm font-medium text-ui-label-ink">
          Contraseña actual
          <input
            autoComplete="current-password"
            className="w-full rounded-xl border border-ui-input-line bg-ui-surface px-4 py-3 text-base font-normal outline-none transition focus:border-ui-accent focus:ring-2 focus:ring-ui-accent/15"
            onChange={(event) => setCurrentPassword(event.target.value)}
            required
            type="password"
            value={currentPassword}
          />
        </label>
        {message && <p className="rounded-xl bg-ui-error-ground px-4 py-3 text-sm text-ui-error-ink" role="status">{message}</p>}
        <button
          className="rounded-xl bg-ui-accent px-5 py-3 font-semibold text-ui-surface transition hover:bg-ui-accent-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ui-accent disabled:cursor-wait disabled:opacity-60"
          disabled={isSubmitting}
          type="submit"
        >
          {isSubmitting ? "Un momento…" : "Agregar llave de acceso"}
        </button>
      </form>
    </section>
  );
}

type RegistrationOptionsResult = {
  options?: PublicKeyCredentialCreationOptionsJSON;
  challengeId?: string;
  message?: string;
};

function formatDate(value: string): string {
  return new Intl.DateTimeFormat("es", { dateStyle: "medium" }).format(new Date(value));
}
