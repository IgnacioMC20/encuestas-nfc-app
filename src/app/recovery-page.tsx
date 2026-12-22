import Link from "next/link";
import type { ReactNode } from "react";

type RecoveryPageProps = {
  title: string;
  description: string;
  children: ReactNode;
};

export function RecoveryPage({ title, description, children }: RecoveryPageProps) {
  return (
    <main className="flex min-h-screen items-center justify-center bg-ui-ground px-5 py-12">
      <section className="w-full max-w-md rounded-3xl border border-ui-line bg-ui-surface p-7 shadow-ui-card sm:p-10">
        <Link className="text-sm font-semibold tracking-wide text-ui-accent" href="/">ENCUESTAS NFC</Link>
        <h1 className="mt-8 text-3xl font-semibold tracking-tight text-ui-ink">{title}</h1>
        <p className="mt-2 mb-8 text-sm leading-relaxed text-ui-muted">{description}</p>
        {children}
        <p className="mt-7 text-center text-sm text-ui-muted">
          <Link className="font-semibold text-ui-accent underline-offset-4 hover:underline" href="/iniciar-sesion">
            Volver a iniciar sesión
          </Link>
        </p>
      </section>
    </main>
  );
}
