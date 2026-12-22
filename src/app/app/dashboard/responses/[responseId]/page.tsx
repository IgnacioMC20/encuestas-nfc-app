import type { Metadata } from "next";
import { Suspense } from "react";
import { LoadingState } from "../../workspace-ui";
import { HistoricalResponse } from "./response-view";

export const metadata: Metadata = { title: "Respuesta | Encuestas NFC" };

export default async function ResponsePage({ params }: { params: Promise<{ responseId: string }> }) {
  const { responseId } = await params;
  return <Suspense fallback={<LoadingState label="Cargando respuesta…" />}><HistoricalResponse responseId={responseId} /></Suspense>;
}
