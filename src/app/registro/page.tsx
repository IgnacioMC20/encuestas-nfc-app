import type { Metadata } from "next";
import { AuthPage } from "../auth-page";

export const metadata: Metadata = {
  title: "Crear cuenta | Encuestas NFC",
};

export default function RegisterPage() {
  return <AuthPage mode="register" />;
}
