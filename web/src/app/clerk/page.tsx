import { notFound, redirect } from "next/navigation";
import type { Metadata } from "next";
import { currentUser } from "@/lib/auth";
import { canRecordHouseSteps } from "@/lib/permissions";
import { clerkOffice } from "@/lib/queries";
import { openaiConfigured } from "@/lib/ai/openai";
import { ClerkOfficeView } from "./ClerkOffice";

export const metadata: Metadata = { title: "Clerk's Office" };
export const dynamic = "force-dynamic";

export default async function Clerk({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const [{ tab }, user] = await Promise.all([searchParams, currentUser()]);
  if (!user) redirect("/signin?next=/clerk");
  if (!canRecordHouseSteps(user)) notFound();
  const initial = tab === "intake" || tab === "accounts" ? tab : "bills";
  return <ClerkOfficeView data={await clerkOffice()} initialTab={initial} aiReady={openaiConfigured()} />;
}
