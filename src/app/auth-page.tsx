import Link from "next/link";
import { AuthForm } from "./auth-form";

type AuthPageProps = {
  mode: "login" | "register";
  redirectTo?: string;
};

export function AuthPage({ mode, redirectTo }: AuthPageProps) {
  const isRegister = mode === "register";

  return (
    <main className="flex min-h-screen items-center justify-center bg-ui-ground px-5 py-12">
      <section className="w-full max-w-md rounded-3xl border border-ui-line bg-ui-surface p-7 shadow-ui-card sm:p-10">
        <Link className="text-sm font-semibold tracking-wide text-ui-accent" href="/">
          ENCUESTAS NFC
        </Link>
        <h1 className="mt-8 text-3xl font-semibold tracking-tight text-ui-ink">
          {isRegister ? "Crea tu cuenta" : "Inicia sesión"}
        </h1>
        <p className="mt-2 mb-8 text-sm leading-relaxed text-ui-muted">
          {isRegister
            ? "Confirma tu correo para crear la cuenta y registrar tu negocio."
            : "Entra para continuar con tu cuenta."}
        </p>
        <AuthForm mode={mode} redirectTo={redirectTo} />
        {!isRegister && (
          <div className="mt-5 flex flex-wrap justify-center gap-x-5 gap-y-2 text-sm">
            <Link className="font-medium text-ui-accent underline-offset-4 hover:underline" href="/restablecer-contrasena">
              Olvidé mi contraseña
            </Link>
            <Link className="font-medium text-ui-accent underline-offset-4 hover:underline" href="/reenviar-verificacion">
              Verificar mi correo
            </Link>
          </div>
        )}
        <p className="mt-7 text-center text-sm text-ui-muted">
          {isRegister ? "¿Ya tienes cuenta?" : "¿Primera vez aquí?"}{" "}
          <Link
            className="font-semibold text-ui-accent underline-offset-4 hover:underline"
            href={isRegister ? "/iniciar-sesion" : "/registro"}
          >
            {isRegister ? "Inicia sesión" : "Crea una cuenta"}
          </Link>
        </p>
      </section>
    </main>
  );
}
