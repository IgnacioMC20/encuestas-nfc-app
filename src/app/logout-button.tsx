"use client";

import { useState } from "react";

export function LogoutButton({ className = "mt-6" }: { className?: string }) {
  const [error, setError] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function logOut() {
    setError(false);
    setIsSubmitting(true);
    try {
      const response = await fetch("/api/v1/auth/logout", { method: "POST" });
      if (!response.ok) {
        setError(true);
        return;
      }
      window.location.assign(new URL("/iniciar-sesion", window.location.origin).href);
    } catch {
      setError(true);
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <div className={className}>
      <button
        className="rounded-xl border border-ui-input-line px-4 py-2.5 text-sm font-semibold text-ui-label-ink transition hover:bg-ui-surface-hover disabled:opacity-60"
        disabled={isSubmitting}
        onClick={logOut}
        type="button"
      >
        {isSubmitting ? "Cerrando sesión…" : "Cerrar sesión"}
      </button>
      {error && <p className="mt-3 text-sm text-ui-error-ink" role="alert">No se pudo cerrar la sesión. Inténtalo de nuevo.</p>}
    </div>
  );
}
