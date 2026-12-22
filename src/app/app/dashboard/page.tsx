import type { Metadata } from "next";
import { Suspense } from "react";
import { DashboardResults } from "./results-view";
import { LoadingState } from "./workspace-ui";

export const metadata: Metadata = { title: "Resultados | Encuestas NFC" };

export default function DashboardPage() {
  return <Suspense fallback={<LoadingState label="Cargando resultados…" />}><DashboardResults /></Suspense>;
}
