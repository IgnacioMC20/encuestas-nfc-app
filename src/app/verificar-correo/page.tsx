import type { Metadata } from "next";
import { RecoveryPage } from "../recovery-page";
import { RecoveryRequestForm } from "../recovery-request-form";
import { TokenPasswordForm } from "../token-password-form";

export const metadata: Metadata = {
  title: "Verificar correo | Encuestas NFC",
  robots: { index: false, follow: false },
};

export default async function VerifyEmailPage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string | string[] }>;
}) {
  const { token } = await searchParams;
  const verificationToken = typeof token === "string" ? token : "";
  return (
    <RecoveryPage
      title={verificationToken ? "Verifica tu correo" : "Verifica tu correo"}
      description={verificationToken
        ? "Confirma tu correo y crea una contraseña para terminar de configurar tu cuenta."
        : "Pide un enlace nuevo para verificar tu correo y crear tu contraseña."}
    >
      {verificationToken
        ? <TokenPasswordForm flow="verification" token={verificationToken} />
        : <RecoveryRequestForm mode="verification-resend" />}
    </RecoveryPage>
  );
}
