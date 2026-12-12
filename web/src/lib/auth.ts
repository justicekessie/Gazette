import "server-only";
import { cookies } from "next/headers";
import { cache } from "react";
import { userForToken, SESSION_TTL_MS } from "./services/identity";

export const SESSION_COOKIE = "gz_session";

export const currentUser = cache(async () => {
  const jar = await cookies();
  return userForToken(jar.get(SESSION_COOKIE)?.value);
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
