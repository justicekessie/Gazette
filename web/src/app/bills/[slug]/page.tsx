import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { currentUser } from "@/lib/auth";
import { billView } from "@/lib/queries";
import { isMP, isOfficial, isVerified } from "@/lib/permissions";
import { minorityStatements } from "@/lib/services/house";
import { stageIndex } from "@/lib/domain";
import { BillReader } from "./BillReader";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const v = await billView(slug, null);
  return { title: v?.title ?? "Bill not found", description: v?.summary };
}

export default async function BillPage({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ clause?: string; tab?: string }> }) {
  const [{ slug }, sp, user] = await Promise.all([params, searchParams, currentUser()]);
  const view = await billView(slug, user);
  if (!view) notFound();
  const reportLaid = view.track === "gazetted" && stageIndex(view.stageKey) >= stageIndex("report_laid");
  const minority = view.track === "gazetted"
    ? { items: await minorityStatements(view.id, user), canFile: await isMP(user), reportLaid }
    : null;
  return <BillReader view={view} signedIn={!!user} verified={isVerified(user)} isOfficial={isOfficial(user)} initialClause={sp.clause} initialTab={sp.tab} minority={minority} />;
}
