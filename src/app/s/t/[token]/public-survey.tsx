"use client";

import Link from "next/link";
import { usePublicSurvey } from "../../../../lib/use-surveys";
import { Icon, LoadingState } from "../../../app/dashboard/workspace-ui";
import { SurveyFields } from "../../../survey-fields";

export function PublicSurveyPage({ token }: { token: string }) {
  const response = usePublicSurvey(token);

  if (response.isLoading) return <main className="public-survey-shell"><div className="public-survey-sheet"><LoadingState label="Cargando encuesta…" /></div></main>;

  if (!response.survey) return <main className="public-survey-shell"><section className="public-survey-sheet public-survey-unavailable"><div className="empty-icon"><Icon name="link" /></div><h1>Encuesta no disponible</h1><p role="alert">{response.error ?? "Este enlace no está activo. Pide al negocio un enlace nuevo."}</p><a className="ui-button ui-secondary" href={`/s/t/${encodeURIComponent(token)}`}>Volver a intentar</a></section></main>;

  const { definition, tenantName } = response.survey;
  return (
    <main className="public-survey-shell">
      <div className="public-business">{tenantName}</div>
      {response.isSubmitted ? <section aria-live="polite" className="public-survey-sheet public-survey-success"><div className="success-icon"><Icon name="check" /></div><h1>¡Gracias!</h1><p>{definition.thankYouMessage || "Tu respuesta se guardó."}</p></section> : <form className="public-survey-sheet" onSubmit={(event) => { event.preventDefault(); void response.submit(); }}>
        <h1>{definition.title}</h1>
        {definition.description && <p className="survey-description">{definition.description}</p>}
        <SurveyFields answers={response.answers} definition={definition} disabled={response.isSubmitting || response.requiresReload} fieldErrors={response.fieldErrors} idPrefix="response" onAnswer={response.setAnswer} />
        {response.error && <p className="ui-notice ui-error" role="alert">{response.error}</p>}
        <p className="survey-privacy">{tenantName} usa tus opiniones y comentarios libres para conocer la experiencia y mejorar el servicio. El negocio puede consultar tus respuestas, que se conservan hasta que solicites su eliminación. Evita incluir datos personales en los comentarios. Dudas o solicitudes: <a href="mailto:info@antiguatechlabs.com">info@antiguatechlabs.com</a>. <Link href="/privacidad">Ver política de privacidad</Link>.</p>
        {response.requiresReload ? <a className="ui-button ui-primary survey-submit" href={`/s/t/${encodeURIComponent(token)}`}>Recargar encuesta<Icon name="right" /></a> : <button className="ui-button ui-primary survey-submit" disabled={response.isSubmitting} type="submit">{response.isSubmitting ? "Enviando…" : "Enviar respuesta"}{!response.isSubmitting && <Icon name="right" />}</button>}
      </form>}
      <footer className="public-survey-footer">Encuestas NFC · <Link href="/privacidad">Privacidad</Link></footer>
    </main>
  );
}
