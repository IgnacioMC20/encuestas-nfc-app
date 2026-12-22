"use client";

import Link from "next/link";
import { useState } from "react";
import { QUESTION_LABELS, type QuestionType, type SurveyAnswers, type SurveyDefinition, type SurveyQuestion } from "../../../../../lib/survey-contract";
import { useFormEditor } from "../../../../../lib/use-surveys";
import { SurveyFields } from "../../../../survey-fields";
import { SelectItem, SelectList, SelectPopup, SelectPortal, SelectPositioner, SelectRoot, SelectTrigger, SelectValue } from "../../../../../components/ui/select";
import { Icon, LoadingState, Notice, WorkspaceRecovery } from "../../workspace-ui";

const QUESTION_TYPES: QuestionType[] = ["RATING", "SCALE", "TEXT", "SINGLE_CHOICE", "YES_NO"];

type Editor = ReturnType<typeof useFormEditor>;

function FieldError({ message, id }: { message?: string; id: string }) {
  return message ? <p className="survey-field-error" id={id}>{message}</p> : null;
}

function QuestionEditor({ question, index, total, editor, disabled }: { question: SurveyQuestion; index: number; total: number; editor: Editor; disabled: boolean }) {
  const path = `questions.${index}`;
  const labelError = editor.fieldErrors[`${path}.label`];
  const rangeError = editor.fieldErrors[`${path}.range`];
  const labelId = `question-label-${question.id}`;
  return (
    <section aria-label={`Pregunta ${index + 1}`} className="question-editor">
      <div className="question-editor-toolbar">
        <div><span className="question-index">{index + 1}</span><span>{QUESTION_LABELS[question.type]}</span></div>
        {!disabled && <div className="question-actions">
          <button aria-label={`Subir pregunta ${index + 1}`} className="ui-icon-button" disabled={index === 0} onClick={() => editor.moveQuestion(question.id, -1)} type="button"><Icon name="up" /></button>
          <button aria-label={`Bajar pregunta ${index + 1}`} className="ui-icon-button" disabled={index === total - 1} onClick={() => editor.moveQuestion(question.id, 1)} type="button"><Icon name="down" /></button>
          <button aria-label={`Eliminar pregunta ${index + 1}`} className="ui-icon-button ui-delete" onClick={() => editor.removeQuestion(question.id)} type="button"><Icon name="trash" /></button>
        </div>}
      </div>
      <fieldset className="question-editor-fields" disabled={disabled}>
        <label className="ui-field" htmlFor={labelId}>Pregunta<input aria-describedby={labelError ? `${labelId}-error` : undefined} aria-invalid={Boolean(labelError)} className="ui-input" id={labelId} maxLength={300} onChange={(event) => editor.updateQuestion(question.id, { label: event.currentTarget.value })} placeholder="¿Qué te gustaría preguntar?" required value={question.label} /></label>
        <FieldError id={`${labelId}-error`} message={labelError} />
        {(question.type === "RATING" || question.type === "SCALE") && <label className="ui-field" htmlFor={`question-metric-${question.id}`}>Métrica
          <SelectRoot disabled={disabled} items={[
            { value: null, label: "Sin métrica" },
            question.type === "RATING" ? { value: "SATISFACTION", label: "Satisfacción · 1 a 5" } : { value: "RECOMMENDATION", label: "Recomendación · 0 a 10" },
          ]} onValueChange={(value) => editor.updateQuestion(question.id, { metric: value === "SATISFACTION" || value === "RECOMMENDATION" ? value : undefined })} value={question.metric ?? null}>
            <SelectTrigger id={`question-metric-${question.id}`}><SelectValue placeholder="Sin métrica" /></SelectTrigger>
            <SelectPortal>
              <SelectPositioner sideOffset={4}>
                <SelectPopup>
                  <SelectList>
                    <SelectItem value={null}>Sin métrica</SelectItem>
                    {question.type === "RATING" ? <SelectItem value="SATISFACTION">Satisfacción · 1 a 5</SelectItem> : <SelectItem value="RECOMMENDATION">Recomendación · 0 a 10</SelectItem>}
                  </SelectList>
                </SelectPopup>
              </SelectPositioner>
            </SelectPortal>
          </SelectRoot>
        </label>}
        {question.type === "RATING" && <p className="field-hint">Calificación de 1 a 5.</p>}
        {question.type === "SCALE" && <div className="scale-editor"><label className="ui-field">Desde<input className="ui-input" disabled={disabled || Boolean(question.metric)} max={10} min={0} onChange={(event) => editor.updateQuestion(question.id, { min: Number(event.currentTarget.value) })} step={1} type="number" value={question.min ?? 0} /></label><label className="ui-field">Hasta<input className="ui-input" disabled={disabled || Boolean(question.metric)} max={10} min={0} onChange={(event) => editor.updateQuestion(question.id, { max: Number(event.currentTarget.value) })} step={1} type="number" value={question.max ?? 10} /></label></div>}
        <FieldError id={`${labelId}-range-error`} message={rangeError} />
        {question.type === "SINGLE_CHOICE" && <div className="choice-editor">
          <p className="ui-field-label">Opciones</p>
          {question.options?.map((option, optionIndex) => <div key={option.id}><div className="choice-editor-row"><span aria-hidden="true" className="choice-radio-mark" /><input aria-describedby={editor.fieldErrors[`${path}.options.${optionIndex}.label`] ? `option-error-${option.id}` : undefined} aria-invalid={Boolean(editor.fieldErrors[`${path}.options.${optionIndex}.label`])} aria-label={`Opción ${optionIndex + 1} de la pregunta ${index + 1}`} className="ui-input" maxLength={160} onChange={(event) => editor.updateOption(question.id, option.id, event.currentTarget.value)} placeholder={`Opción ${optionIndex + 1}`} required value={option.label} />{!disabled && <button aria-label={`Eliminar opción ${optionIndex + 1}`} className="ui-icon-button ui-delete" disabled={(question.options?.length ?? 0) <= 2} onClick={() => editor.removeOption(question.id, option.id)} type="button"><Icon name="trash" /></button>}</div><FieldError id={`option-error-${option.id}`} message={editor.fieldErrors[`${path}.options.${optionIndex}.label`]} /></div>)}
          <FieldError id={`${labelId}-options-error`} message={editor.fieldErrors[`${path}.options`]} />
          {!disabled && <button className="ui-text-button" disabled={(question.options?.length ?? 0) >= 10} onClick={() => editor.addOption(question.id)} type="button"><Icon name="plus" />Añadir opción</button>}
        </div>}
        <label className="required-toggle"><input checked={question.required} onChange={(event) => editor.updateQuestion(question.id, { required: event.currentTarget.checked })} type="checkbox" /><span>Obligatoria</span></label>
      </fieldset>
    </section>
  );
}

function SurveyPreview({ definition }: { definition: SurveyDefinition }) {
  const [answers, setAnswers] = useState<SurveyAnswers>({});
  return (
    <div className="survey-preview">
      <div className="preview-label"><Icon name="eye" />Vista previa móvil</div>
      <div className="preview-sheet">
        <h2>{definition.title || "Tu encuesta"}</h2>
        {definition.description && <p className="survey-description">{definition.description}</p>}
        {definition.questions.length ? <SurveyFields answers={answers} definition={definition} idPrefix="preview" onAnswer={(id, value) => setAnswers((current) => ({ ...current, [id]: value }))} /> : <p className="preview-empty">Tus preguntas aparecerán aquí.</p>}
        <button className="ui-button ui-primary survey-submit" disabled type="button">Enviar respuesta<Icon name="right" /></button>
        <p className="preview-footnote">Esta vista no envía respuestas.</p>
      </div>
    </div>
  );
}

export function FormEditor({ formId }: { formId: string }) {
  const editor = useFormEditor(formId);
  const [activeView, setActiveView] = useState<"editor" | "preview">("editor");
  const [questionType, setQuestionType] = useState<QuestionType>("RATING");
  const canEdit = editor.role === "OWNER" || editor.role === "ADMIN";
  const busy = editor.isSaving || editor.isPublishing;

  function updateDefinition(key: "title" | "description" | "thankYouMessage", value: string) {
    editor.setDraft((current) => current ? { ...current, [key]: value } : current);
  }

  async function handleSave(publish = false) {
    const success = publish ? await editor.publish() : await editor.save();
    if (!success) setActiveView("editor");
  }

  if (editor.isLoading) return <LoadingState label="Cargando editor…" />;
  if (!editor.form || !editor.draft) return <><Link className="back-link" href="/app/dashboard/forms"><Icon name="left" />Encuestas</Link><Notice error={editor.error} /><WorkspaceRecovery /></>;

  const draft = editor.draft;
  return (
    <>
      <Link className="back-link" href="/app/dashboard/forms"><Icon name="left" />Encuestas</Link>
      <div className="page-heading editor-heading">
        <div className="editor-title"><h1>{editor.form.title}</h1><div className="editor-status"><span className={`ui-badge ${editor.form.latestVersion ? "ui-badge-live" : ""}`}>{editor.form.latestVersion ? `Publicada · v${editor.form.latestVersion.versionNumber}` : "Borrador"}</span><span aria-live="polite">{editor.isDirty ? "Cambios sin guardar" : "Guardado"}</span></div></div>
        {canEdit && <div className="editor-save-actions"><button className="ui-button ui-secondary" disabled={busy || !editor.isDirty} onClick={() => void handleSave()} type="button">{editor.isSaving ? "Guardando…" : "Guardar borrador"}</button><button className="ui-button ui-primary" disabled={busy || draft.questions.length === 0} onClick={() => void handleSave(true)} type="button">{editor.isPublishing ? "Publicando…" : editor.form.latestVersion ? "Publicar cambios" : "Publicar"}<Icon name="right" /></button></div>}
      </div>
      <Notice error={editor.error} message={editor.message} />
      {editor.form.latestVersion && <div className="published-note"><span>Los clientes ven la última versión publicada.</span><Link href="/app/dashboard/nfc">Compartir<Icon name="link" /></Link></div>}
      {!canEdit && <p className="workspace-footnote">Tienes acceso de solo lectura.</p>}
      <div aria-label="Vista del editor" className="editor-view-switch"><button aria-pressed={activeView === "editor"} onClick={() => setActiveView("editor")} type="button"><Icon name="forms" />Editar</button><button aria-pressed={activeView === "preview"} onClick={() => setActiveView("preview")} type="button"><Icon name="eye" />Vista previa</button></div>
      <div className={`editor-layout editor-view-${activeView}`}>
        <div className="editor-column">
          <section aria-label="Presentación de la encuesta" className="definition-editor">
            <h2>Tu encuesta</h2>
            <fieldset disabled={!canEdit || busy}>
              <label className="ui-field">Título<input aria-describedby={editor.fieldErrors.title ? "title-error" : undefined} aria-invalid={Boolean(editor.fieldErrors.title)} className="ui-input" maxLength={160} onChange={(event) => updateDefinition("title", event.currentTarget.value)} placeholder="Tu opinión cuenta" required value={draft.title} /></label>
              <FieldError id="title-error" message={editor.fieldErrors.title} />
              <label className="ui-field"><span>Introducción<span className="optional-label">Opcional</span></span><textarea className="ui-input" maxLength={500} onChange={(event) => updateDefinition("description", event.currentTarget.value)} placeholder="Invita a tus clientes a compartir su experiencia" rows={3} value={draft.description} /></label>
              <FieldError id="description-error" message={editor.fieldErrors.description} />
            </fieldset>
          </section>
          <div className="section-heading"><h2>Preguntas</h2><span>{draft.questions.length}/20</span></div>
          <FieldError id="questions-error" message={editor.fieldErrors.questions} />
          <div className="question-editor-list">{draft.questions.map((question, index) => <QuestionEditor disabled={!canEdit || busy} editor={editor} index={index} key={question.id} question={question} total={draft.questions.length} />)}</div>
          {canEdit && <div className="add-question">
            <label className="sr-only" htmlFor="new-question-type">Tipo de pregunta</label>
            <SelectRoot disabled={busy || draft.questions.length >= 20} items={QUESTION_TYPES.map((type) => ({ value: type, label: QUESTION_LABELS[type] }))} onValueChange={(value) => { if (value) setQuestionType(value as QuestionType); }} value={questionType}>
              <SelectTrigger id="new-question-type"><SelectValue /></SelectTrigger>
              <SelectPortal>
                <SelectPositioner sideOffset={4}>
                  <SelectPopup>
                    <SelectList>{QUESTION_TYPES.map((type) => <SelectItem key={type} value={type}>{QUESTION_LABELS[type]}</SelectItem>)}</SelectList>
                  </SelectPopup>
                </SelectPositioner>
              </SelectPortal>
            </SelectRoot>
            <button className="ui-button ui-secondary" disabled={busy || draft.questions.length >= 20} onClick={() => editor.addQuestion(questionType)} type="button"><Icon name="plus" />Añadir pregunta</button>
          </div>}
          <section aria-label="Mensaje de agradecimiento" className="definition-editor thank-you-editor"><h2>Al terminar</h2><label className="ui-field">Mensaje de agradecimiento<textarea aria-describedby={editor.fieldErrors.thankYouMessage ? "thank-you-error" : undefined} aria-invalid={Boolean(editor.fieldErrors.thankYouMessage)} className="ui-input" disabled={!canEdit || busy} maxLength={500} onChange={(event) => updateDefinition("thankYouMessage", event.currentTarget.value)} placeholder="Gracias por compartir tu experiencia." rows={3} value={draft.thankYouMessage} /></label><FieldError id="thank-you-error" message={editor.fieldErrors.thankYouMessage} /></section>
        </div>
        <aside aria-label="Vista previa de la encuesta" className="preview-column"><SurveyPreview definition={draft} /></aside>
      </div>
    </>
  );
}
