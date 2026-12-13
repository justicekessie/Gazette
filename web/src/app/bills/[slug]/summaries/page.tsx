import { notFound, redirect } from "next/navigation";
import type { Metadata } from "next";
import { currentUser } from "@/lib/auth";
import { DomainError } from "@/lib/errors";
import { summaryWorkspace } from "@/lib/services/summaries";
import { SummaryEditor } from "./SummaryEditor";

export const metadata: Metadata = { title: "Plain-language summaries" };
export const dynamic = "force-dynamic";
/** Drafting a whole bill's summaries with the AI can take a minute or two (server actions on this page). */
export const maxDuration = 300;

export default async function Summaries({ params }: { params: Promise<{ slug: string }> }) {
  const [{ slug }, user] = await Promise.all([params, currentUser()]);
  if (!user) redirect(`/signin?next=/bills/${slug}/summaries`);
  try {
    return <SummaryEditor view={await summaryWorkspace(user, slug)} />;
  } catch (e) {
    if (e instanceof DomainError) notFound();
    throw e;
  }
}
