import type { Metadata } from "next";
import { currentUser, demoMode } from "@/lib/auth";
import { SignInFlow } from "./SignInFlow";

export const metadata: Metadata = { title: "Sign in" };

export default async function SignIn({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const [{ next }, user] = await Promise.all([searchParams, currentUser()]);
  const safeNext = next && next.startsWith("/") && !next.startsWith("//") ? next : "/";
  // No redirect for signed-in users: completing a sign-in re-renders this page with the new session,
  // and the flow must stay mounted to finish its last step.
  return <SignInFlow next={safeNext} demo={demoMode()} signedIn={!!user} />;
}
