"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";

type TokenPasswordFormProps = {
  flow: "verification" | "password-reset";
  token: string;
};

export function TokenPasswordForm({ flow, token }: TokenPasswordFormProps) {
  const [message, setMessage] = useState<string | null>(null);
  const [isComplete, setIsComplete] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage(null);
    setIsSubmitting(true);
    const formData = new FormData(event.currentTarget);
    const payload = Object.fromEntries(formData.entries());
    const endpoint = flow === "verification" ? "verification/complete" : "password-reset/complete";

    try {
      const response = await fetch(`/api/v1/auth/${endpoint}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const result: unknown = await response.json();
      const responseMessage = getResponseMessage(result);
      if (!response.ok) {
        setMessage(responseMessage ?? "No se pudo completar la solicitud. Inténtalo de nuevo.");
        return;
      }
      setMessage(responseMessage ?? "La contraseña se actualizó. Inicia sesión.");
      setIsComplete(true);
    } catch {
      setMessage("No se pudo conectar. Revisa tu conexión e inténtalo de nuevo.");
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <div>
      {isComplete ? (
        <div className="space-y-5">
          <p className="rounded-xl bg-ui-success-ground px-4 py-3 text-sm text-ui-success-ink" role="status">{message}</p>
          <Link className="block text-center font-semibold text-ui-accent underline-offset-4 hover:underline" href="/iniciar-sesion">
            Ir a iniciar sesión
          </Link>
        </div>
      ) : (
        <form className="space-y-5" onSubmit={handleSubmit}>
          <input name="token" type="hidden" value={token} />
          <label className="block space-y-2 text-sm font-medium text-ui-label-ink">
            Nueva contraseña
            <input
              autoComplete="new-password"
              className="w-full rounded-xl border border-ui-input-line bg-ui-surface px-4 py-3 text-base font-normal outline-none transition focus:border-ui-accent focus:ring-2 focus:ring-ui-accent/15"
              maxLength={128}
              minLength={12}
              name="password"
              required
              type="password"
            />
            <span className="block text-xs font-normal text-ui-muted">Usa entre 12 y 128 caracteres.</span>
          </label>
          <label className="block space-y-2 text-sm font-medium text-ui-label-ink">
            Confirma la contraseña
            <input
              autoComplete="new-password"
              className="w-full rounded-xl border border-ui-input-line bg-ui-surface px-4 py-3 text-base font-normal outline-none transition focus:border-ui-accent focus:ring-2 focus:ring-ui-accent/15"
              maxLength={128}
              minLength={12}
              name="passwordConfirmation"
              required
              type="password"
            />
          </label>
          {message && <p className="rounded-xl bg-ui-error-ground px-4 py-3 text-sm text-ui-error-ink" role="alert">{message}</p>}
          <button
            className="w-full rounded-xl bg-ui-accent px-5 py-3.5 font-semibold text-ui-surface transition hover:bg-ui-accent-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ui-accent disabled:cursor-wait disabled:opacity-60"
            disabled={isSubmitting}
            type="submit"
          >
            {isSubmitting ? "Un momento…" : flow === "verification" ? "Verificar correo y crear cuenta" : "Actualizar contraseña"}
          </button>
        </form>
      )}
    </div>
  );
}

function getResponseMessage(value: unknown): string | null {
  if (typeof value !== "object" || value === null || !("message" in value)) {
    return null;
  }
  return typeof value.message === "string" ? value.message : null;
}
