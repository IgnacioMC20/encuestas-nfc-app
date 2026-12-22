const APP_ORIGIN = "https://encuestas-nfc.invalid";
const APP_ROOT = "/app";

export function getSafeAppRedirect(value: unknown): string {
  if (
    typeof value !== "string"
    || value.length > 2048
    || !(value === APP_ROOT || value.startsWith(`${APP_ROOT}/`) || value.startsWith(`${APP_ROOT}?`) || value.startsWith(`${APP_ROOT}#`))
    || /[\u0000-\u001f\u007f\\]/u.test(value)
  ) {
    return APP_ROOT;
  }

  try {
    const target = new URL(value, APP_ORIGIN);
    if (target.origin !== APP_ORIGIN || !(target.pathname === APP_ROOT || target.pathname.startsWith(`${APP_ROOT}/`))) {
      return APP_ROOT;
    }

    return `${target.pathname}${target.search}${target.hash}`;
  } catch {
    return APP_ROOT;
  }
}
