import "server-only";
import { cookies } from "next/headers";
import { getSessionUser, SESSION_COOKIE_NAME } from "./auth";

export async function getCurrentSession() {
  const cookieStore = await cookies();
  return getSessionUser(cookieStore.get(SESSION_COOKIE_NAME)?.value);
}
