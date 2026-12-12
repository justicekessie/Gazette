import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { currentUser } from "@/lib/auth";
import { billView } from "@/lib/queries";
import { isOfficial } from "@/lib/permissions";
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
  return <BillReader view={view} signedIn={!!user} isOfficial={isOfficial(user)} initialClause={sp.clause} initialTab={sp.tab} />;
}
