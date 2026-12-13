import { notFound, redirect } from "next/navigation";
import type { Metadata } from "next";
import { currentUser } from "@/lib/auth";
import { canRecordHouseSteps } from "@/lib/permissions";
import { clerkOffice } from "@/lib/queries";
import { openaiConfigured } from "@/lib/ai/openai";
import { gazettementQueue } from "@/lib/services/gazettement";
import { ClerkOfficeView } from "./ClerkOffice";

export const metadata: Metadata = { title: "Clerk's Office" };
export const dynamic = "force-dynamic";

export default async function Clerk({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const [{ tab }, user] = await Promise.all([searchParams, currentUser()]);
  if (!user) redirect("/signin?next=/clerk");
  if (!canRecordHouseSteps(user)) notFound();
  const initial = tab === "intake" || tab === "accounts" || tab === "gazettement" ? tab : "bills";
  const [data, requests] = await Promise.all([clerkOffice(), gazettementQueue()]);
  return <ClerkOfficeView data={data} requests={requests} initialTab={initial} aiReady={openaiConfigured()} />;
}
