import { currentSession, demoMode } from "@/lib/auth";
import { SignInFlow } from "../signin/SignInFlow";

export const metadata = { title: "Sign up" };

export default async function SignUp({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const [{ next }, session] = await Promise.all([searchParams, currentSession()]);
  const safeNext = typeof next === "string" && /^\/(?!\/)/.test(next) && !/[\\\x00-\x1f]/.test(next) ? next : "/";
  return (
    <SignInFlow
      signup
      next={safeNext}
      demo={demoMode()}
      signedIn={!!session && !session.needs}
      pendingStep={session?.needs ?? null}
    />
  );
}
