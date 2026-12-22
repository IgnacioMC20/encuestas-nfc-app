"use client";

import type { SurveyAnswer, SurveyAnswers, SurveyDefinition } from "../lib/survey-contract";
import { Icon } from "./app/dashboard/workspace-ui";

type SurveyFieldsProps = {
  definition: SurveyDefinition;
  answers: SurveyAnswers;
  onAnswer: (id: string, value: SurveyAnswer) => void;
  fieldErrors?: Record<string, string>;
  disabled?: boolean;
  idPrefix: string;
};

export function SurveyFields({ definition, answers, onAnswer, fieldErrors = {}, disabled, idPrefix }: SurveyFieldsProps) {
  return (
    <div className="survey-questions">
      {definition.questions.map((question, index) => {
        const fieldId = `${idPrefix}-${question.id}`;
        const error = fieldErrors[question.id];
        const minimum = question.type === "RATING" ? 1 : question.min ?? 0;
        const maximum = question.type === "RATING" ? 5 : question.max ?? 10;
        return (
          <fieldset aria-describedby={error ? `${fieldId}-error` : undefined} aria-invalid={Boolean(error)} className={`survey-question ${error ? "has-error" : ""}`} disabled={disabled} key={question.id}>
            <legend><span className="survey-question-number">{index + 1}.</span> {question.label || "Escribe tu pregunta"}{question.required ? <span aria-label="Obligatoria" className="required-mark"> *</span> : <span className="optional-label">Opcional</span>}</legend>
            {question.type === "TEXT" ? (
              <textarea aria-label={question.label || "Respuesta"} className="ui-input survey-textarea" id={fieldId} maxLength={2000} onChange={(event) => onAnswer(question.id, event.currentTarget.value)} placeholder="Escribe tu respuesta" required={question.required} rows={4} value={typeof answers[question.id] === "string" ? answers[question.id] as string : ""} />
            ) : question.type === "RATING" || question.type === "SCALE" ? (
              <>
                <div className={`survey-numbers ${question.type === "RATING" ? "survey-rating" : ""}`}>
                  {Array.from({ length: Math.max(0, Math.min(11, maximum - minimum + 1)) }, (_, step) => minimum + step).map((value) => (
                    <label className="survey-answer-tile" key={value}>
                      <input checked={answers[question.id] === value} name={fieldId} onChange={() => onAnswer(question.id, value)} required={question.required} type="radio" value={value} />
                      <span>{question.type === "RATING" && <Icon name="star" />}<span>{value}</span></span>
                    </label>
                  ))}
                </div>
                <div aria-hidden="true" className="survey-range-labels"><span>{question.metric === "RECOMMENDATION" ? "Nada probable" : "Menor"}</span><span>{question.metric === "RECOMMENDATION" ? "Muy probable" : "Mayor"}</span></div>
              </>
            ) : question.type === "YES_NO" ? (
              <div className="survey-yes-no">
                {[{ value: true, label: "Sí" }, { value: false, label: "No" }].map((option) => <label className="survey-choice" key={option.label}><input checked={answers[question.id] === option.value} name={fieldId} onChange={() => onAnswer(question.id, option.value)} required={question.required} type="radio" /><span>{option.label}</span></label>)}
              </div>
            ) : (
              <div className="survey-options">{question.options?.map((option) => <label className="survey-choice" key={option.id}><input checked={answers[question.id] === option.id} name={fieldId} onChange={() => onAnswer(question.id, option.id)} required={question.required} type="radio" value={option.id} /><span>{option.label || "Opción sin nombre"}</span></label>)}</div>
            )}
            {error && <p className="survey-field-error" id={`${fieldId}-error`}>{error}</p>}
          </fieldset>
        );
      })}
    </div>
  );
}
