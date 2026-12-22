import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { PasskeyManagement } from "../../passkey-management";
import { getCurrentSession } from "../../../lib/auth-session";

export const metadata: Metadata = {
  title: "Seguridad de la cuenta | Encuestas NFC",
  robots: { index: false, follow: false },
};

export default async function AccountSecurityPage() {
  const session = await getCurrentSession();
  if (!session) {
    redirect("/iniciar-sesion?redirect=%2Fapp%2Fseguridad");
  }

  return (
    <section className="mx-auto w-full max-w-3xl rounded-3xl border border-ui-line bg-ui-surface p-7 sm:p-10">
      <p className="text-sm text-ui-muted">{session.email}</p>
      <h1 className="mt-2 text-3xl font-semibold tracking-tight text-ui-ink">Seguridad de la cuenta</h1>
      <PasskeyManagement />
    </section>
  );
}
