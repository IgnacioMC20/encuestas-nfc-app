import type { Metadata } from "next";
import { PublicSurveyPage } from "./public-survey";

export const metadata: Metadata = { title: "Comparte tu experiencia | Encuestas NFC", robots: { index: false, follow: false } };

export default async function SurveyPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return <PublicSurveyPage token={token} />;
}
