import "server-only";
import { cookies } from "next/headers";
import { cache } from "react";
import { sessionState, SESSION_TTL_MS } from "./services/identity";

export const SESSION_COOKIE = "gz_session";

/** The session behind the cookie, including one still waiting at the two-factor step. */
export const currentSession = cache(async () => {
  const jar = await cookies();
  return sessionState(jar.get(SESSION_COOKIE)?.value);
});

/** The signed-in user. Null while a required two-factor step is still missing. */
export const currentUser = cache(async () => {
  const st = await currentSession();
  return st && !st.needs ? st.user : null;
});

export async function setSessionCookie(token: string) {
  const jar = await cookies();
  jar.set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: SESSION_TTL_MS / 1000,
  });
}

export async function clearSessionCookie() {
  const jar = await cookies();
  jar.delete(SESSION_COOKIE);
}

export function demoMode(): boolean {
  return process.env.DEMO_MODE === "true";
}
