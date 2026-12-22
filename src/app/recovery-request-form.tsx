"use client";

import { useState, type FormEvent } from "react";

type RecoveryRequestFormProps = {
  mode: "password-reset" | "verification-resend";
};

export function RecoveryRequestForm({ mode }: RecoveryRequestFormProps) {
  const [message, setMessage] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage(null);
    setIsSubmitting(true);
    const formData = new FormData(event.currentTarget);

    try {
      const endpoint = mode === "password-reset" ? "password-reset" : "verification/resend";
      const response = await fetch(`/api/v1/auth/${endpoint}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(Object.fromEntries(formData.entries())),
      });
      const result: unknown = await response.json();
      setMessage(getResponseMessage(result) ?? "No se pudo completar la solicitud. Inténtalo de nuevo.");
    } catch {
      setMessage("No se pudo conectar. Revisa tu conexión e inténtalo de nuevo.");
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <form className="space-y-5" onSubmit={handleSubmit}>
      <label className="block space-y-2 text-sm font-medium text-ui-label-ink">
        Correo electrónico
        <input
          autoComplete="email"
          className="w-full rounded-xl border border-ui-input-line bg-ui-surface px-4 py-3 text-base font-normal outline-none transition focus:border-ui-accent focus:ring-2 focus:ring-ui-accent/15"
          maxLength={254}
          name="email"
          required
          type="email"
        />
      </label>
      {message && <p className="rounded-xl bg-ui-success-ground px-4 py-3 text-sm text-ui-success-ink" role="status">{message}</p>}
      <button
        className="w-full rounded-xl bg-ui-accent px-5 py-3.5 font-semibold text-ui-surface transition hover:bg-ui-accent-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ui-accent disabled:cursor-wait disabled:opacity-60"
        disabled={isSubmitting}
        type="submit"
      >
        {isSubmitting ? "Un momento…" : mode === "password-reset" ? "Enviar instrucciones" : "Enviar enlace de verificación"}
      </button>
    </form>
  );
}

function getResponseMessage(value: unknown): string | null {
  if (typeof value !== "object" || value === null || !("message" in value)) {
    return null;
  }
  return typeof value.message === "string" ? value.message : null;
}
