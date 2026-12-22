"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { QUESTION_LABELS } from "../../../../lib/survey-contract";
import { useFormsWorkspace } from "../../../../lib/use-surveys";
import { Icon, LoadingState, Notice, WorkspaceRecovery } from "../workspace-ui";

export default function FormsPage() {
  const workspace = useFormsWorkspace();
  const router = useRouter();
  const [copySourceId, setCopySourceId] = useState("");
  const [questionIds, setQuestionIds] = useState<string[]>([]);
  const canEdit = workspace.role === "OWNER" || workspace.role === "ADMIN";
  const publishedForms = workspace.forms.filter((form) => form.status === "PUBLISHED" && form.latestVersion);
  const activeForm = publishedForms.find((form) => form.id === workspace.activeFormId) ?? null;
  const copySource = workspace.forms.find((form) => form.id === copySourceId) ?? null;

  async function handleCreate() {
    const id = await workspace.createForm();
    if (id) router.push(`/app/dashboard/forms/${id}`);
  }

  async function handleDuplicate(formId: string) {
    const id = await workspace.createForm({ copyFromFormId: formId });
    if (id) router.push(`/app/dashboard/forms/${id}`);
  }

  function chooseCopySource(formId: string) {
    const source = workspace.forms.find((form) => form.id === formId);
    setCopySourceId(formId);
    setQuestionIds(source?.draftDefinition.questions.map((question) => question.id) ?? []);
  }

  function toggleQuestion(questionId: string) {
    setQuestionIds((current) => current.includes(questionId)
      ? current.filter((id) => id !== questionId)
      : [...current, questionId]);
  }

  async function handleCopyQuestions(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!copySource || questionIds.length === 0) return;
    const id = await workspace.createForm({ copyFromFormId: copySource.id, questionIds });
    if (id) router.push(`/app/dashboard/forms/${id}`);
  }

  return (
    <>
      <div className="page-heading">
        <div><h1>Encuestas</h1>{workspace.tenant && <p>{workspace.tenant.name}</p>}</div>
        {canEdit && <button className="ui-button ui-primary" disabled={workspace.isCreating} onClick={() => void handleCreate()} type="button"><Icon name="plus" />{workspace.isCreating ? "Creando…" : "Nueva encuesta"}</button>}
      </div>
      <Notice error={workspace.error} message={workspace.message} />
      {workspace.isLoading ? <LoadingState /> : !workspace.role ? <WorkspaceRecovery /> : <>
        <section aria-label="Encuesta activa" className="active-form-panel">
          <div>
            <h2>Encuesta activa</h2>
            <p>{canEdit ? "Esta encuesta se usará en los enlaces NFC y QR." : "Encuesta que se usa en los enlaces NFC y QR."}</p>
          </div>
          {canEdit ? <label className="ui-field" htmlFor="active-form">Seleccionar encuesta publicada
            <select className="ui-input" disabled={publishedForms.length === 0 || workspace.activatingFormId !== null} id="active-form" onChange={(event) => { if (event.currentTarget.value) void workspace.activateForm(event.currentTarget.value); }} value={activeForm?.id ?? ""}>
              <option disabled value="">{publishedForms.length ? "Selecciona una encuesta" : "Publica una encuesta primero"}</option>
              {publishedForms.map((form) => <option key={form.id} value={form.id}>{form.title}</option>)}
            </select>
          </label> : <p aria-live="polite" className="active-form-current">{activeForm?.title ?? "No hay una encuesta publicada activa."}</p>}
          {workspace.activatingFormId && <span aria-live="polite" className="active-form-progress" role="status">Actualizando…</span>}
        </section>

        {workspace.forms.length === 0 ? (
          <section className="workspace-empty">
            <div className="empty-icon"><Icon name="forms" /></div>
            <h2>Tu primera encuesta</h2>
            <p>{canEdit ? "Crea tus preguntas, publica y comparte el enlace con tus clientes." : "Las encuestas de este negocio aparecerán aquí cuando un administrador las cree."}</p>
            {canEdit && <button className="ui-button ui-primary" disabled={workspace.isCreating} onClick={() => void handleCreate()} type="button"><Icon name="plus" />Crear encuesta</button>}
          </section>
        ) : (
          <section aria-label="Encuestas del negocio" className="form-list">
            {workspace.forms.map((form) => (
              <article className="form-list-row" key={form.id}>
                <Link className="form-list-item" href={`/app/dashboard/forms/${form.id}`}>
                  <div className="form-list-icon"><Icon name="forms" /></div>
                  <div className="form-list-content">
                    <h2>{form.title}</h2>
                    <p>{form.draftDefinition.questions.length} {form.draftDefinition.questions.length === 1 ? "pregunta" : "preguntas"}{form.latestVersion && <><span aria-hidden="true"> · </span>Versión {form.latestVersion.versionNumber}</>}</p>
                  </div>
                  <div className="form-list-badges">
                    <span className={`ui-badge ${form.status === "PUBLISHED" ? "ui-badge-live" : ""}`}>{form.status === "ARCHIVED" ? "Archivada" : form.status === "PUBLISHED" ? "Publicada" : "Borrador"}</span>
                    {form.id === workspace.activeFormId && <span className="ui-badge ui-badge-active">Activa</span>}
                  </div>
                  <Icon className="form-list-arrow" name="right" />
                </Link>
                {canEdit && <button aria-label={`Duplicar ${form.title}`} className="ui-icon-button form-duplicate" disabled={workspace.isCreating} onClick={() => void handleDuplicate(form.id)} type="button"><Icon name="copy" /></button>}
              </article>
            ))}
          </section>
        )}

        {canEdit && workspace.forms.length > 0 && <details className="question-copy-panel">
          <summary><Icon name="copy" />Crear encuesta con preguntas guardadas</summary>
          <form onSubmit={(event) => void handleCopyQuestions(event)}>
            <label className="ui-field" htmlFor="copy-source">Encuesta de origen
              <select className="ui-input" disabled={workspace.isCreating} id="copy-source" onChange={(event) => chooseCopySource(event.currentTarget.value)} value={copySourceId}>
                <option value="">Selecciona una encuesta</option>
                {workspace.forms.map((form) => <option key={form.id} value={form.id}>{form.title}</option>)}
              </select>
            </label>
            {copySource && <>
              {copySource.draftDefinition.questions.length ? <>
                <div className="question-copy-heading"><p className="ui-field-label">Preguntas que se copiarán</p><span>{questionIds.length} seleccionadas</span></div>
                <fieldset className="question-copy-list" disabled={workspace.isCreating}>
                  <legend className="sr-only">Seleccionar preguntas para el nuevo borrador</legend>
                  {copySource.draftDefinition.questions.map((question, index) => <label className="question-copy-option" key={question.id}>
                    <input checked={questionIds.includes(question.id)} onChange={() => toggleQuestion(question.id)} type="checkbox" />
                    <span><strong>{index + 1}. {question.label || `Pregunta ${index + 1}`}</strong><small>{QUESTION_LABELS[question.type]}</small></span>
                  </label>)}
                </fieldset>
                <button className="ui-button ui-primary" disabled={workspace.isCreating || questionIds.length === 0} type="submit"><Icon name="copy" />{workspace.isCreating ? "Creando…" : "Crear borrador"}</button>
              </> : <p className="field-hint">Esta encuesta todavía no tiene preguntas guardadas.</p>}
            </>}
          </form>
        </details>}
      </>}
      {workspace.role === "VIEWER" && <p className="workspace-footnote">Tienes acceso de solo lectura.</p>}
    </>
  );
}
