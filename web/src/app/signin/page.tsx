import type { Metadata } from "next";
import { currentSession, demoMode } from "@/lib/auth";
import { SignInFlow } from "./SignInFlow";

export const metadata: Metadata = { title: "Sign in" };

export default async function SignIn({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const [{ next }, session] = await Promise.all([searchParams, currentSession()]);
  const safeNext = typeof next === "string" && /^\/(?!\/)/.test(next) && !/[\\\x00-\x1f]/.test(next) ? next : "/";
  // No redirect for signed-in users: completing a sign-in re-renders this page with the new session,
  // and the flow must stay mounted to finish its last step.
  // A session waiting at the two-factor step (e.g. an official sent here by a protected page) resumes there.
  return (
    <SignInFlow
      next={safeNext}
      demo={demoMode()}
      signedIn={!!session && !session.needs}
      pendingStep={session?.needs ?? null}
    />
  );
}
