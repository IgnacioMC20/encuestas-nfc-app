import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { getCurrentSession } from "../lib/auth-session";
import { LandingMotion } from "./landing-motion";
import { LandingPricing } from "./landing-pricing";

export const metadata: Metadata = {
  title: "Encuestas NFC | Encuestas para tu negocio",
  description:
    "Crea encuestas, compártelas por NFC o QR y consulta las respuestas de tus clientes en un solo panel.",
};

function LandingBrand() {
  return (
    <Link aria-label="Encuestas NFC, inicio" className="landing-brand" href="/">
      <svg aria-hidden="true" fill="none" stroke="currentColor" strokeLinecap="round" strokeWidth="3.5" viewBox="0 0 32 32">
        <path d="M4 13a5 5 0 0 1 0 6M10 9a11 11 0 0 1 0 14M16 5a17 17 0 0 1 0 22M22 2a23 23 0 0 1 0 28" />
      </svg>
      Encuestas NFC
    </Link>
  );
}

function CreateLink({ signedIn, registerLabel = "Crear cuenta" }: { signedIn: boolean; registerLabel?: string }) {
  return (
    <Link className="landing-button" href={signedIn ? "/app" : "/registro"}>
      {signedIn ? "Ir a mi panel" : registerLabel}
      <svg aria-hidden="true" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" viewBox="0 0 24 24">
        <path d="M4 12h16m-7-7 7 7-7 7" />
      </svg>
    </Link>
  );
}

export default async function HomePage() {
  const signedIn = Boolean(await getCurrentSession());

  return (
    <LandingMotion>
      <a className="landing-skip-link" href="#contenido">Saltar al contenido</a>
      <header className="landing-header landing-wrap" data-landing-enter>
        <LandingBrand />
        <nav aria-label="Navegación principal" className="landing-nav">
          <a href="#producto">Inicio</a>
          <a href="#beneficios">Cómo funciona</a>
          <a href="#planes">Planes</a>
          <a href="#preguntas">Preguntas</a>
        </nav>
        {signedIn ? <CreateLink signedIn /> : <Link className="landing-login" href="/iniciar-sesion">Iniciar sesión</Link>}
      </header>

      <main id="contenido">
        <section aria-labelledby="hero-title" className="landing-hero landing-wrap" id="producto">
          <div className="landing-copy" data-landing-enter>
            <h1 id="hero-title">Escucha a tus clientes, <span>mejora tu negocio.</span></h1>
            <p>Descubre qué valoran tus clientes y qué puedes mejorar con encuestas por NFC o QR.</p>
            <CreateLink registerLabel="Crear mi primera encuesta" signedIn={signedIn} />
          </div>
          <Image
            alt="Una clienta usa su teléfono junto al código QR y la etiqueta NFC de una cafetería. La tarjeta muestra «Excelente atención» como ejemplo de opinión."
            className="landing-hero-image"
            data-landing-enter
            height={734}
            preload
            sizes="(min-width: 82rem) 40rem, (min-width: 48rem) 49vw, 90vw"
            src="/images/hero-image.webp"
            width={976}
          />
        </section>

        <section aria-labelledby="benefits-title" className="landing-benefits" id="beneficios">
          <div className="landing-wrap">
            <div className="landing-steps-heading" data-landing-reveal>
              <h2 id="benefits-title">De la opinión a la mejora en 3 pasos</h2>
              <p className="landing-scroll-hint">
                Desliza para ver los 3 pasos
                <svg aria-hidden="true" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.7" viewBox="0 0 24 24">
                  <path d="M4 12h16m-6-6 6 6-6 6" />
                </svg>
              </p>
            </div>
            <ol aria-label="Pasos para empezar" className="landing-steps" data-landing-reveal="group" role="list" tabIndex={0}>
              <li>
                <span aria-hidden="true" className="landing-step-number">01</span>
                <p>Crea y publica una encuesta para conocer la experiencia de tus clientes.</p>
              </li>
              <li>
                <span aria-hidden="true" className="landing-step-number">02</span>
                <p>Compártela con un código QR, un enlace o una etiqueta NFC.</p>
              </li>
              <li>
                <span aria-hidden="true" className="landing-step-number">03</span>
                <p>Consulta las respuestas y métricas para ver qué funciona y qué puedes mejorar.</p>
              </li>
            </ol>
          </div>
        </section>

        <section aria-labelledby="plans-title" className="landing-pricing landing-wrap" id="planes">
          <LandingPricing />
          <div className="landing-plans-end">
            <p>No se realizan cobros. Las cantidades de negocios son referencias comerciales y actualmente no se aplican.</p>
          </div>
        </section>

        <section aria-labelledby="faq-title" className="landing-faq landing-wrap" id="preguntas">
          <h2 data-landing-reveal id="faq-title">¿Tienes dudas?</h2>
          <div className="landing-questions">
            <details data-landing-order="0" data-landing-reveal>
              <summary><span>¿Qué pasa con mi QR si hago cambios en la encuesta?</span><span aria-hidden="true" className="landing-question-toggle" /></summary>
              <p>Al publicar la nueva versión, el mismo QR o etiqueta NFC lleva a tus clientes a los cambios.</p>
            </details>
            <details data-landing-order="1" data-landing-reveal>
              <summary><span>¿Cómo puedo compartir mi encuesta?</span><span aria-hidden="true" className="landing-question-toggle" /></summary>
              <p>Puedes usar una etiqueta NFC, mostrar el código QR o enviar el enlace directamente.</p>
            </details>
            <details data-landing-order="2" data-landing-reveal>
              <summary><span>¿Qué necesitan mis clientes para responder?</span><span aria-hidden="true" className="landing-question-toggle" /></summary>
              <p>Solo abrir el enlace en el navegador de su teléfono. La encuesta no requiere descargar una app ni crear una cuenta.</p>
            </details>
            <details data-landing-order="3" data-landing-reveal>
              <summary><span>¿Qué tipo de preguntas puedo hacer?</span><span aria-hidden="true" className="landing-question-toggle" /></summary>
              <p>Puedes combinar calificaciones, escalas, opciones, respuestas de sí o no y comentarios para conocer mejor la experiencia.</p>
            </details>
          </div>
        </section>
      </main>

      <footer className="landing-footer landing-wrap">
        <div className="landing-footer-credit">
          <p className="landing-footer-credit-byline">
            Desarrollado por <a href="https://antiguatechlabs.com/es">Antigua Tech Labs</a>
          </p>
          <p className="landing-footer-credit-description">
            Soluciones digitales a la medida que crecen con tu negocio.
          </p>
        </div>
      </footer>
    </LandingMotion>
  );
}
