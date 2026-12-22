import Link from "next/link";
import type { Metadata } from "next";
import { Suspense } from "react";
import { WorkspaceNavigation } from "./workspace-ui";
import { TenantSelector } from "./tenant-selector";
import { LogoutButton } from "../../logout-button";

export const metadata: Metadata = { title: "Mi negocio | Encuestas NFC", robots: { index: false, follow: false } };

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="workspace-shell">
      <a className="skip-link" href="#workspace-content">Saltar al contenido</a>
      <header className="workspace-header">
        <div className="workspace-header-inner">
          <Link className="workspace-brand" href="/">Encuestas NFC<span className="brand-dot" aria-hidden="true" /></Link>
          <div className="workspace-header-controls">
            <Suspense><TenantSelector /></Suspense>
            <Link className="workspace-account" href="/app/seguridad">Seguridad</Link>
            <LogoutButton className="m-0" />
          </div>
        </div>
        <div className="workspace-nav-inner"><Suspense><WorkspaceNavigation /></Suspense></div>
      </header>
      <main className="workspace-main" id="workspace-content">{children}</main>
    </div>
  );
}
