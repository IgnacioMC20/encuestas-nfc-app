"use client";

import Image from "next/image";
import Link from "next/link";
import { useState, type FormEvent } from "react";
import { useNfcTags } from "../../../../lib/use-surveys";
import { Icon, LoadingState, Notice, WorkspaceRecovery } from "../workspace-ui";

export default function NfcPage() {
  const workspace = useNfcTags();
  const [copyMessage, setCopyMessage] = useState<string | null>(null);
  const [copyError, setCopyError] = useState<string | null>(null);
  const canEdit = workspace.role === "OWNER" || workspace.role === "ADMIN";
  const publishedForms = workspace.forms.filter((form) => form.status === "PUBLISHED" && form.latestVersion);
  const activeForm = publishedForms.find((form) => form.id === workspace.activeFormId) ?? null;

  async function handleCreate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setCopyMessage(null);
    setCopyError(null);
    await workspace.createTag();
  }

  async function copyUrl(url: string) {
    setCopyMessage(null);
    setCopyError(null);
    try {
      await navigator.clipboard.writeText(url);
      setCopyMessage("Enlace copiado.");
    } catch {
      setCopyError("No se pudo copiar. Selecciona el enlace y cópialo manualmente.");
    }
  }

  return (
    <>
      <div className="page-heading"><div><h1>NFC y QR</h1><p>Un mismo enlace para acercar, escanear o compartir.</p></div></div>
      <Notice error={copyError ?? workspace.error} message={copyMessage ?? workspace.message} />
      {workspace.isLoading ? <LoadingState label="Cargando enlaces…" /> : !workspace.role ? <WorkspaceRecovery /> : <>
        <section aria-label="Encuesta activa para los enlaces" className="active-form-panel">
          <div>
            <h2>Encuesta activa</h2>
            <p>Los enlaces NFC y QR del negocio usan esta encuesta.</p>
          </div>
          {canEdit ? <label className="ui-field" htmlFor="active-form-nfc">Seleccionar encuesta publicada
            <select className="ui-input" disabled={publishedForms.length === 0 || workspace.activatingFormId !== null} id="active-form-nfc" onChange={(event) => { if (event.currentTarget.value) void workspace.activateForm(event.currentTarget.value); }} value={activeForm?.id ?? ""}>
              <option disabled value="">{publishedForms.length ? "Selecciona una encuesta" : "Publica una encuesta primero"}</option>
              {publishedForms.map((form) => <option key={form.id} value={form.id}>{form.title}</option>)}
            </select>
          </label> : <p aria-live="polite" className="active-form-current">{activeForm?.title ?? "No hay una encuesta publicada activa."}</p>}
          {workspace.activatingFormId && <span aria-live="polite" className="active-form-progress" role="status">Actualizando enlaces…</span>}
        </section>

        {canEdit && activeForm && <form className="create-tag-form" onSubmit={(event) => void handleCreate(event)}>
          <div className="create-tag-copy"><h2>Crear enlace NFC y QR</h2><p>Abrirá la encuesta activa: «{activeForm.title}». Puedes cambiarla cuando quieras.</p></div>
          <button className="ui-button ui-primary" disabled={workspace.isCreating || workspace.activatingFormId !== null} type="submit"><Icon name="plus" />{workspace.isCreating ? "Generando…" : "Crear enlace y QR"}</button>
        </form>}

        {workspace.tags.length === 0 ? <section className="workspace-empty"><div className="empty-icon"><Icon name="qr" /></div><h2>{activeForm ? "Listo para compartir" : "Publica tu primera encuesta"}</h2><p>{activeForm ? canEdit ? "Crea un enlace para una etiqueta NFC y su código QR." : "Los enlaces compartidos por el negocio aparecerán aquí." : publishedForms.length ? "Elige una encuesta activa para preparar enlaces NFC y QR." : "Cada enlace NFC o QR abre una encuesta publicada."}</p>{publishedForms.length === 0 && <Link className="ui-button ui-secondary" href="/app/dashboard/forms">Ver encuestas<Icon name="right" /></Link>}</section> : <div className="tag-list">{workspace.tags.map((tag, index) => <article className={`tag-item ${!tag.active ? "tag-inactive" : ""}`} key={tag.id}>
          <div className="tag-qr"><Image alt={`Código QR del enlace NFC ${index + 1}`} height={184} src={tag.qrDataUrl} unoptimized width={184} /></div>
          <div className="tag-content"><div className="tag-heading"><div><h2>Enlace NFC y QR</h2><p className="tag-form-current">Encuesta vigente: {activeForm?.title ?? "Sin encuesta activa"}</p></div><span className={`ui-badge ${tag.active ? "ui-badge-live" : ""}`}>{tag.active ? "Activo" : "Pausado"}</span></div>
            <label className="ui-field" htmlFor={`tag-url-${index}`}>Enlace para NFC<input className="ui-input tag-url" id={`tag-url-${index}`} onFocus={(event) => event.currentTarget.select()} readOnly value={tag.url} /></label>
            <div className="tag-actions"><button className="ui-button ui-secondary" onClick={() => void copyUrl(tag.url)} type="button"><Icon name="copy" />Copiar enlace</button><a className="ui-button ui-secondary" download={`encuesta-${tag.id}.svg`} href={tag.qrDataUrl}><Icon name="download" />Descargar QR</a><a aria-label={`Abrir enlace NFC y QR ${index + 1}`} className="ui-icon-button" href={tag.url} rel="noreferrer" target="_blank"><Icon name="external" /></a></div>
            {canEdit && <button className="ui-text-button tag-toggle" disabled={workspace.busyTagId === tag.id} onClick={() => { setCopyMessage(null); void workspace.setTagActive(tag.id, !tag.active); }} type="button">{workspace.busyTagId === tag.id ? "Actualizando…" : tag.active ? "Pausar enlace" : "Activar enlace"}</button>}
          </div>
        </article>)}</div>}
        {workspace.tags.length > 0 && <p className="workspace-footnote">Al cambiar la encuesta activa, los enlaces conservan su estado activo o pausado y abren la selección vigente.</p>}
        {workspace.role === "VIEWER" && <p className="workspace-footnote">Tienes acceso de solo lectura.</p>}
      </>}
    </>
  );
}
