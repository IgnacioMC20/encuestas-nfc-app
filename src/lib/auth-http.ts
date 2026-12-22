import "server-only";
import {
  PREAUTH_COOKIE_LIFETIME_SECONDS,
  PREAUTH_COOKIE_NAME,
  SESSION_COOKIE_NAME,
  SESSION_LIFETIME_SECONDS,
} from "./auth";

const MAX_AUTH_BODY_BYTES = 8 * 1024;

export function hasSameOrigin(request: Request): boolean {
  const origin = request.headers.get("origin");
  if (!origin) {
    return false;
  }

  try {
    const expectedOrigin = process.env.APP_ORIGIN
      ? new URL(process.env.APP_ORIGIN).origin
      : new URL(request.url).origin;
    const providedOrigin = new URL(origin);
    return providedOrigin.origin === expectedOrigin && origin === providedOrigin.origin;
  } catch {
    return false;
  }
}

export function isJsonRequest(request: Request): boolean {
  return request.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase() === "application/json";
}

export async function readJsonObject(
  request: Request,
  maxBytes = MAX_AUTH_BODY_BYTES,
): Promise<Record<string, unknown> | null> {
  const contentLength = request.headers.get("content-length");
  if (contentLength && (!/^\d+$/.test(contentLength) || Number(contentLength) > maxBytes)) {
    return null;
  }

  const reader = request.body?.getReader();
  if (!reader) {
    return null;
  }

  const chunks: Uint8Array[] = [];
  let totalBytes = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) {
        break;
      }
      totalBytes += value.byteLength;
      if (totalBytes > maxBytes) {
        await reader.cancel();
        return null;
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  const bytes = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }

  try {
    const value: unknown = JSON.parse(new TextDecoder().decode(bytes));
    if (typeof value !== "object" || value === null || Array.isArray(value)) {
      return null;
    }
    return value as Record<string, unknown>;
  } catch {
    return null;
  }
}

export function authJson(
  body: Record<string, unknown>,
  status = 200,
  headers?: HeadersInit,
): Response {
  const responseHeaders = new Headers(headers);
  responseHeaders.set("Cache-Control", "no-store");
  return Response.json(body, { status, headers: responseHeaders });
}

export function appendSessionCookie(response: Response, token: string, expiresAt: Date): Response {
  response.headers.append("Set-Cookie", serializeSessionCookie(token, expiresAt));
  return response;
}

export function appendPreAuthCookie(response: Response, token: string): Response {
  response.headers.append("Set-Cookie", serializePreAuthCookie(token));
  return response;
}

export function clearPreAuthCookie(response: Response): Response {
  response.headers.append("Set-Cookie", serializePreAuthCookie("", 0));
  return response;
}

export function clearSessionCookie(response: Response): Response {
  response.headers.append("Set-Cookie", serializeSessionCookie("", new Date(0), 0));
  return response;
}

export function getSessionToken(request: Request): string | null {
  return getCookieToken(request, SESSION_COOKIE_NAME);
}

export function getPreAuthSessionToken(request: Request): string | null {
  return getCookieToken(request, PREAUTH_COOKIE_NAME);
}

function getCookieToken(request: Request, cookieName: string): string | null {
  const cookieHeader = request.headers.get("cookie");
  if (!cookieHeader) {
    return null;
  }

  for (const entry of cookieHeader.split(";")) {
    const separator = entry.indexOf("=");
    if (separator < 0 || entry.slice(0, separator).trim() !== cookieName) {
      continue;
    }
    const token = entry.slice(separator + 1).trim();
    return /^[A-Za-z0-9_-]{43}$/.test(token) ? token : null;
  }

  return null;
}

function serializeSessionCookie(token: string, expiresAt: Date, maxAge = SESSION_LIFETIME_SECONDS): string {
  const attributes = [
    `${SESSION_COOKIE_NAME}=${token}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    `Max-Age=${maxAge}`,
    `Expires=${expiresAt.toUTCString()}`,
  ];
  if (process.env.NODE_ENV === "production") {
    attributes.push("Secure");
  }
  return attributes.join("; ");
}

function serializePreAuthCookie(token: string, maxAge = PREAUTH_COOKIE_LIFETIME_SECONDS): string {
  const expiresAt = new Date(Date.now() + maxAge * 1000);
  const attributes = [
    `${PREAUTH_COOKIE_NAME}=${token}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Strict",
    `Max-Age=${maxAge}`,
    `Expires=${expiresAt.toUTCString()}`,
  ];
  if (process.env.NODE_ENV === "production") {
    attributes.push("Secure");
  }
  return attributes.join("; ");
}
