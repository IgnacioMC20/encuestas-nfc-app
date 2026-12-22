import "server-only";
import { Resend } from "resend";

type EmailMessage = {
  to: string;
  subject: string;
  text: string;
  html: string;
};

type EmailSender = (message: EmailMessage) => Promise<void>;

let testEmailSender: EmailSender | null = null;

export function setEmailSenderForTests(sender: EmailSender | null): void {
  testEmailSender = sender;
}

export async function sendVerificationEmail(email: string, token: string): Promise<void> {
  const link = makeEmailLink("/verificar-correo", token);
  await sendEmail({
    to: email,
    subject: "Verifica tu correo | Encuestas NFC",
    text: `Confirma que tienes acceso a este correo y crea tu contraseña: ${link}\n\nEl enlace vence en 24 horas.`,
    html: `<p>Confirma que tienes acceso a este correo y crea tu contraseña.</p><p><a href="${escapeHtml(link)}">Verificar correo y crear contraseña</a></p><p>El enlace vence en 24 horas.</p>`,
  });
}

export async function sendPasswordResetEmail(email: string, token: string): Promise<void> {
  const link = makeEmailLink("/restablecer-contrasena", token);
  await sendEmail({
    to: email,
    subject: "Restablece tu contraseña | Encuestas NFC",
    text: `Restablece tu contraseña desde este enlace: ${link}\n\nEl enlace vence en una hora.`,
    html: `<p>Solicitaste restablecer la contraseña de tu cuenta.</p><p><a href="${escapeHtml(link)}">Restablecer contraseña</a></p><p>El enlace vence en una hora. Si no hiciste esta solicitud, ignora este mensaje.</p>`,
  });
}

async function sendEmail(message: EmailMessage): Promise<void> {
  if (testEmailSender) {
    await testEmailSender(message);
    return;
  }

  if (process.env.NODE_ENV === "test" || process.env.NODE_TEST_CONTEXT) {
    throw new Error("Email delivery must be mocked during tests.");
  }

  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.EMAIL_FROM;
  if (!apiKey || !from) {
    throw new Error("Email delivery is not configured.");
  }

  const resend = new Resend(apiKey);
  const { error } = await resend.emails.send({ ...message, from });
  if (error) {
    throw new Error("Email delivery failed.");
  }
}

function makeEmailLink(path: string, token: string): string {
  const configuredOrigin = process.env.APP_ORIGIN;
  if (!configuredOrigin) {
    throw new Error("APP_ORIGIN is not configured.");
  }
  const origin = new URL(configuredOrigin);
  if (origin.origin !== configuredOrigin || !["http:", "https:"].includes(origin.protocol)) {
    throw new Error("APP_ORIGIN must be an origin URL.");
  }
  if (process.env.NODE_ENV === "production" && origin.protocol !== "https:") {
    throw new Error("APP_ORIGIN must use HTTPS in production.");
  }
  const link = new URL(path, origin);
  link.searchParams.set("token", token);
  return link.href;
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  })[character] ?? character);
}
