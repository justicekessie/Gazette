import { notFound, redirect } from "next/navigation";
import type { Metadata } from "next";
import { currentUser } from "@/lib/auth";
import { DomainError } from "@/lib/errors";
import { themeWorkspace } from "@/lib/services/themes";
import { ThemeReview } from "./ThemeReview";

export const metadata: Metadata = { title: "Themes in public input" };
export const dynamic = "force-dynamic";
/** Grouping every clause with the AI can take a few minutes (server actions on this page). */
export const maxDuration = 300;

export default async function Themes({ params }: { params: Promise<{ slug: string }> }) {
  const [{ slug }, user] = await Promise.all([params, currentUser()]);
  if (!user) redirect(`/signin?next=/bills/${slug}/themes`);
  try {
    return <ThemeReview view={await themeWorkspace(user, slug)} />;
  } catch (e) {
    if (e instanceof DomainError) notFound();
    throw e;
  }
}
