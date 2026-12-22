import type { Metadata } from "next";
import { RecoveryPage } from "../recovery-page";
import { RecoveryRequestForm } from "../recovery-request-form";

export const metadata: Metadata = {
  title: "Verificar correo | Encuestas NFC",
  robots: { index: false, follow: false },
};

export default function ResendVerificationPage() {
  return (
    <RecoveryPage
      title="Verifica tu correo"
      description="Te enviaremos un enlace para confirmar tu correo y crear una contraseña."
    >
      <RecoveryRequestForm mode="verification-resend" />
    </RecoveryPage>
  );
}
