"use client";

import { useState, type FormEvent } from "react";
import { getSafeAppRedirect } from "../lib/app-redirect";
import { PasskeyLoginButton } from "./passkey-login-button";

type AuthFormProps = {
  mode: "login" | "register";
  redirectTo?: string;
};

export function AuthForm({ mode, redirectTo }: AuthFormProps) {
  const isRegister = mode === "register";
  const [message, setMessage] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage(null);
    setNotice(null);
    setIsSubmitting(true);

    const formData = new FormData(event.currentTarget);
    const payload = Object.fromEntries(formData.entries());

    try {
      const response = await fetch(`/api/v1/auth/${isRegister ? "register" : "login"}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const result: unknown = await response.json();

      if (!response.ok) {
        setMessage(getResponseMessage(result) ?? "No se pudo completar la solicitud. Inténtalo de nuevo.");
        return;
      }

      if (isRegister) {
        setNotice(getResponseMessage(result) ?? "Te enviaremos un enlace si el correo puede registrarse.");
        return;
      }

      const destination = getSafeAppRedirect(redirectTo);
      window.location.assign(new URL(destination, window.location.origin).href);
    } catch {
      setMessage("No se pudo conectar. Revisa tu conexión e inténtalo de nuevo.");
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <form className="space-y-5" onSubmit={handleSubmit}>
      {isRegister && (
        <label className="block space-y-2 text-sm font-medium text-ui-label-ink">
          Nombre del negocio
          <input
            autoComplete="organization"
            className="w-full rounded-xl border border-ui-input-line bg-ui-surface px-4 py-3 text-base font-normal outline-none transition focus:border-ui-accent focus:ring-2 focus:ring-ui-accent/15"
            maxLength={100}
            minLength={2}
            name="businessName"
            required
          />
        </label>
      )}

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

      {!isRegister && (
        <label className="block space-y-2 text-sm font-medium text-ui-label-ink">
          Contraseña
          <input
            autoComplete="current-password"
            className="w-full rounded-xl border border-ui-input-line bg-ui-surface px-4 py-3 text-base font-normal outline-none transition focus:border-ui-accent focus:ring-2 focus:ring-ui-accent/15"
            maxLength={128}
            name="password"
            required
            type="password"
          />
        </label>
      )}

      {notice && <p className="rounded-xl bg-ui-success-ground px-4 py-3 text-sm text-ui-success-ink" role="status">{notice}</p>}
      {message && (
        <p className="rounded-xl bg-ui-error-ground px-4 py-3 text-sm text-ui-error-ink" role="alert">
          {message}
        </p>
      )}

      <button
        className="w-full rounded-xl bg-ui-accent px-5 py-3.5 font-semibold text-ui-surface transition hover:bg-ui-accent-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ui-accent disabled:cursor-wait disabled:opacity-60"
        disabled={isSubmitting}
        type="submit"
      >
        {isSubmitting ? "Un momento…" : isRegister ? "Enviar enlace de verificación" : "Iniciar sesión"}
      </button>
      {!isRegister && (
        <>
          <div className="flex items-center gap-3 text-xs text-ui-muted" aria-hidden="true">
            <span className="h-px flex-1 bg-ui-line" />
            o
            <span className="h-px flex-1 bg-ui-line" />
          </div>
          <PasskeyLoginButton redirectTo={redirectTo} />
        </>
      )}
    </form>
  );
}

function getResponseMessage(value: unknown): string | null {
  if (typeof value !== "object" || value === null || !("message" in value)) {
    return null;
  }
  return typeof value.message === "string" ? value.message : null;
}
