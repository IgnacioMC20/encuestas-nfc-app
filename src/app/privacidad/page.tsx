import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: "Privacidad | Encuestas NFC",
  description: "Información sobre el uso de las respuestas enviadas en Encuestas NFC.",
};

export default function PrivacyPage() {
  return (
    <main className="privacy-policy-shell">
      <article className="privacy-policy-card">
        <Link className="privacy-policy-back" href="/">Encuestas NFC</Link>
        <header className="privacy-policy-header">
          <h1>Privacidad de las encuestas</h1>
          <p>Información sobre el uso de las respuestas que envías mediante Encuestas NFC.</p>
        </header>
        <section aria-labelledby="privacy-purpose">
          <h2 id="privacy-purpose">Uso de las respuestas</h2>
          <p>El negocio que comparte la encuesta usa las opiniones para conocer la experiencia de sus clientes y decidir mejoras. Esto incluye las opciones, calificaciones y comentarios de texto libre que decidas compartir.</p>
        </section>
        <section aria-labelledby="privacy-access">
          <h2 id="privacy-access">Quién puede consultarlas</h2>
          <p>El negocio que publica la encuesta puede consultar las respuestas individuales desde su panel de Encuestas NFC.</p>
        </section>
        <section aria-labelledby="privacy-retention">
          <h2 id="privacy-retention">Conservación y contacto</h2>
          <p>Las respuestas se conservan hasta que se solicite su eliminación. Para hacer una pregunta o solicitar que se elimine una respuesta, escribe a <a href="mailto:info@antiguatechlabs.com">info@antiguatechlabs.com</a>.</p>
        </section>
        <p className="privacy-policy-note">Esta página describe el uso actual de las respuestas en Encuestas NFC.</p>
      </article>
    </main>
  );
}
