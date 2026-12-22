"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";

type IconName = "results" | "forms" | "qr" | "plus" | "left" | "right" | "up" | "down" | "trash" | "eye" | "check" | "copy" | "download" | "external" | "star" | "link";

const ICONS: Record<IconName, ReactNode> = {
  results: <><path d="M4 3v18h17M8 16v-4M13 16V6M18 16V9" /></>,
  forms: <><rect x="5" y="3" width="14" height="18" rx="2" /><path d="M9 8h6M9 12h6M9 16h3" /></>,
  qr: <><rect x="3" y="3" width="6" height="6" rx="1" /><rect x="15" y="3" width="6" height="6" rx="1" /><rect x="3" y="15" width="6" height="6" rx="1" /><path d="M15 15h3v3h3M15 21v-3M21 12v3M12 3v3M12 12h3M3 12h3M12 18v3M18 21h3" /></>,
  plus: <path d="M12 5v14M5 12h14" />,
  left: <path d="m12 5-7 7 7 7M5 12h14" />,
  right: <path d="m12 5 7 7-7 7M5 12h14" />,
  up: <path d="m5 14 7-7 7 7" />,
  down: <path d="m5 10 7 7 7-7" />,
  trash: <><path d="M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7M14 10v7" /></>,
  eye: <><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z" /><circle cx="12" cy="12" r="3" /></>,
  check: <path d="m5 12 4 4L19 6" />,
  copy: <><rect x="8" y="8" width="12" height="13" rx="2" /><path d="M16 8V3H3v13h5" /></>,
  download: <><path d="M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5" /></>,
  external: <><path d="M14 3h7v7M21 3 10 14M10 3H3v18h18v-7" /></>,
  star: <path d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2-5.6-3-5.6 3 1.1-6.2L3 9.6l6.2-.9L12 3Z" />,
  link: <><path d="m10 13 4-4M8 16l-2 2a4 4 0 0 1-6-6l5-5a4 4 0 0 1 6 0M13 8l2-2a4 4 0 0 1 6 6l-5 5a4 4 0 0 1-6 0" transform="translate(1 0)" /></>,
};

export function Icon({ name, className = "" }: { name: IconName; className?: string }) {
  return <svg aria-hidden="true" className={`ui-icon ${className}`} fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.7" viewBox="0 0 24 24">{ICONS[name]}</svg>;
}

export function WorkspaceNavigation() {
  const pathname = usePathname();
  return (
    <nav aria-label="Navegación del negocio" className="workspace-nav">
      <Link aria-current={pathname === "/app/dashboard" || pathname.startsWith("/app/dashboard/responses/") ? "page" : undefined} href="/app/dashboard"><Icon name="results" />Resultados</Link>
      <Link aria-current={pathname.startsWith("/app/dashboard/forms") ? "page" : undefined} href="/app/dashboard/forms"><Icon name="forms" />Encuestas</Link>
      <Link aria-current={pathname.startsWith("/app/dashboard/nfc") ? "page" : undefined} href="/app/dashboard/nfc"><Icon name="qr" />NFC y QR</Link>
    </nav>
  );
}

export function Notice({ error, message }: { error?: string | null; message?: string | null }) {
  return <>{error && <p className="ui-notice ui-error" role="alert">{error}</p>}{message && <p className="ui-notice ui-success" role="status"><Icon name="check" />{message}</p>}</>;
}

export function LoadingState({ label = "Cargando encuestas…" }: { label?: string }) {
  return <div aria-busy="true" className="workspace-loading" role="status"><span className="sr-only">{label}</span><div /><div /><div /></div>;
}

export function WorkspaceRecovery() {
  return <p className="workspace-recovery"><span>Elige un negocio en el selector del encabezado.</span><span aria-hidden="true">·</span><Link href="/iniciar-sesion">Iniciar sesión</Link></p>;
}
