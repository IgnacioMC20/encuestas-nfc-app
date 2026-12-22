"use client";

import { startAuthentication, type PublicKeyCredentialRequestOptionsJSON } from "@simplewebauthn/browser";
import { useState } from "react";
import { getSafeAppRedirect } from "../lib/app-redirect";

type PasskeyLoginButtonProps = { redirectTo?: string };

export function PasskeyLoginButton({ redirectTo }: PasskeyLoginButtonProps) {
  const [message, setMessage] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function handleClick() {
    setMessage(null);
    setIsSubmitting(true);
    try {
      const optionsResponse = await fetch("/api/v1/auth/passkeys/authentication/options", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{}",
      });
      const optionsResult = await optionsResponse.json() as PasskeyOptionsResult;
      if (!optionsResponse.ok || !optionsResult.options || !optionsResult.challengeId) {
        throw new Error(optionsResult.message ?? "No se pudo iniciar el acceso con llave de acceso.");
      }

      const credential = await startAuthentication({ optionsJSON: optionsResult.options });
      const verifyResponse = await fetch("/api/v1/auth/passkeys/authentication/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ challengeId: optionsResult.challengeId, response: credential }),
      });
      const verifyResult = await verifyResponse.json() as { message?: string };
      if (!verifyResponse.ok) {
        throw new Error(verifyResult.message ?? "No se pudo verificar la llave de acceso.");
      }
      window.location.assign(new URL(getSafeAppRedirect(redirectTo), window.location.origin).href);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "No se pudo iniciar sesión con la llave de acceso.");
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <div className="space-y-3">
      <button
        className="w-full rounded-xl border border-ui-input-line bg-ui-surface px-5 py-3.5 font-semibold text-ui-ink transition hover:bg-ui-ground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ui-accent disabled:cursor-wait disabled:opacity-60"
        disabled={isSubmitting}
        onClick={handleClick}
        type="button"
      >
        {isSubmitting ? "Esperando llave de acceso…" : "Entrar con llave de acceso"}
      </button>
      {message && <p className="rounded-xl bg-ui-error-ground px-4 py-3 text-sm text-ui-error-ink" role="alert">{message}</p>}
    </div>
  );
}

type PasskeyOptionsResult = {
  options?: PublicKeyCredentialRequestOptionsJSON;
  challengeId?: string;
  message?: string;
};
