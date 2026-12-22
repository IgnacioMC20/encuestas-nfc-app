import type { Metadata } from "next";
import { getSafeAppRedirect } from "../../lib/app-redirect";
import { AuthPage } from "../auth-page";

export const metadata: Metadata = {
  title: "Iniciar sesión | Encuestas NFC",
};

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ redirect?: string | string[] }>;
}) {
  const { redirect } = await searchParams;
  return (
    <AuthPage
      mode="login"
      redirectTo={getSafeAppRedirect(redirect)}
    />
  );
}
