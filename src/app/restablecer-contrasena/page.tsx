import type { Metadata } from "next";
import { RecoveryPage } from "../recovery-page";
import { RecoveryRequestForm } from "../recovery-request-form";
import { TokenPasswordForm } from "../token-password-form";

export const metadata: Metadata = {
  title: "Restablecer contraseña | Encuestas NFC",
  robots: { index: false, follow: false },
};

export default async function PasswordResetPage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string | string[] }>;
}) {
  const { token } = await searchParams;
  const resetToken = typeof token === "string" ? token : "";
  return (
    <RecoveryPage
      title={resetToken ? "Crea una contraseña nueva" : "Restablece tu contraseña"}
      description={resetToken
        ? "Elige una contraseña para volver a entrar en tu cuenta."
        : "Te enviaremos un enlace para cambiar la contraseña."}
    >
      {resetToken
        ? <TokenPasswordForm flow="password-reset" token={resetToken} />
        : <RecoveryRequestForm mode="password-reset" />}
    </RecoveryPage>
  );
}
