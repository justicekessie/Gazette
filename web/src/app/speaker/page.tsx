import { notFound, redirect } from "next/navigation";
import type { Metadata } from "next";
import { currentUser } from "@/lib/auth";
import { canDecideGazettement } from "@/lib/permissions";
import { speakerDesk } from "@/lib/services/gazettement";
import { SpeakerDeskView } from "./SpeakerDesk";

export const metadata: Metadata = { title: "Speaker's Desk" };
export const dynamic = "force-dynamic";

export default async function Speaker() {
  const user = await currentUser();
  if (!user) redirect("/signin?next=/speaker");
  if (!canDecideGazettement(user)) notFound();
  return <SpeakerDeskView d={await speakerDesk()} />;
}
