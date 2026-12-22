import type { ReactNode } from "react";
import { redirect } from "next/navigation";
import { getCurrentSession } from "../../lib/auth-session";

export default async function AppLayout({ children }: { children: ReactNode }) {
  const session = await getCurrentSession();
  if (!session) {
    redirect("/iniciar-sesion?redirect=%2Fapp");
  }

  return children;
}
