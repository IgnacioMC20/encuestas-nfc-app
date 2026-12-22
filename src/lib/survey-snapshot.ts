import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";

export const SURVEY_SNAPSHOT_LIFETIME_MS = 60 * 60 * 1000;

export type SurveySnapshot = {
  tagId: string;
  tenantId: string;
  formId: string;
  versionId: string;
};

export type SurveySnapshotVerification =
  | { kind: "valid"; snapshot: SurveySnapshot; expiresAt: number }
  | { kind: "expired" }
  | { kind: "invalid" }
  | { kind: "unconfigured" };

type SurveySnapshotPayload = SurveySnapshot & { v: 1; expiresAt: number };

const SNAPSHOT_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const SNAPSHOT_KEYS = ["expiresAt", "formId", "tagId", "tenantId", "v", "versionId"];

export function isSurveySnapshotConfigured(): boolean {
  const secret = process.env.SURVEY_SNAPSHOT_SECRET;
  return Boolean(secret && secret.trim().length > 0 && Buffer.byteLength(secret, "utf8") >= 32);
}

export function createSurveySnapshotToken(
  snapshot: SurveySnapshot,
  expiresAt = new Date(Date.now() + SURVEY_SNAPSHOT_LIFETIME_MS),
): string {
  const secret = getSurveySnapshotSecret();
  const payload: SurveySnapshotPayload = {
    v: 1,
    ...snapshot,
    expiresAt: Math.floor(expiresAt.getTime() / 1000),
  };
  const encodedPayload = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const signature = createHmac("sha256", secret).update(encodedPayload).digest("base64url");
  return `${encodedPayload}.${signature}`;
}

export function verifySurveySnapshotToken(token: string): SurveySnapshotVerification {
  const secret = getConfiguredSurveySnapshotSecret();
  if (!secret) return { kind: "unconfigured" };

  const [encodedPayload, encodedSignature, extra] = token.split(".");
  if (
    extra !== undefined ||
    !encodedPayload ||
    encodedPayload.length > 2048 ||
    !/^[A-Za-z0-9_-]+$/.test(encodedPayload) ||
    !encodedSignature ||
    !/^[A-Za-z0-9_-]{43}$/.test(encodedSignature)
  ) {
    return { kind: "invalid" };
  }

  const signatureBytes = Buffer.from(encodedSignature, "base64url");
  if (signatureBytes.toString("base64url") !== encodedSignature) return { kind: "invalid" };
  const expectedSignature = createHmac("sha256", secret).update(encodedPayload).digest();
  if (signatureBytes.length !== expectedSignature.length || !timingSafeEqual(signatureBytes, expectedSignature)) {
    return { kind: "invalid" };
  }

  let value: unknown;
  try {
    const payloadBytes = Buffer.from(encodedPayload, "base64url");
    if (payloadBytes.toString("base64url") !== encodedPayload) return { kind: "invalid" };
    value = JSON.parse(payloadBytes.toString("utf8")) as unknown;
  } catch {
    return { kind: "invalid" };
  }

  if (!isSurveySnapshotPayload(value)) return { kind: "invalid" };
  if (value.expiresAt <= Math.floor(Date.now() / 1000)) return { kind: "expired" };

  const { tagId, tenantId, formId, versionId } = value;
  return { kind: "valid", snapshot: { tagId, tenantId, formId, versionId }, expiresAt: value.expiresAt };
}

function getSurveySnapshotSecret(): string {
  const secret = getConfiguredSurveySnapshotSecret();
  if (!secret) throw new Error("SURVEY_SNAPSHOT_SECRET must contain at least 32 bytes.");
  return secret;
}

function getConfiguredSurveySnapshotSecret(): string | null {
  const secret = process.env.SURVEY_SNAPSHOT_SECRET;
  return secret && secret.trim().length > 0 && Buffer.byteLength(secret, "utf8") >= 32 ? secret : null;
}

function isSurveySnapshotPayload(value: unknown): value is SurveySnapshotPayload {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const record = value as Record<string, unknown>;
  const keys = Object.keys(record).sort();
  return (
    keys.length === SNAPSHOT_KEYS.length &&
    keys.every((key, index) => key === SNAPSHOT_KEYS[index]) &&
    record.v === 1 &&
    typeof record.expiresAt === "number" &&
    Number.isSafeInteger(record.expiresAt) &&
    record.expiresAt > 0 &&
    typeof record.tagId === "string" &&
    SNAPSHOT_ID_PATTERN.test(record.tagId) &&
    typeof record.tenantId === "string" &&
    SNAPSHOT_ID_PATTERN.test(record.tenantId) &&
    typeof record.formId === "string" &&
    SNAPSHOT_ID_PATTERN.test(record.formId) &&
    typeof record.versionId === "string" &&
    SNAPSHOT_ID_PATTERN.test(record.versionId)
  );
}
