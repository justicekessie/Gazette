import { consultationDrafts, homeBills, platformStats } from "@/lib/queries";
import { HomeClient } from "./HomeClient";

export const dynamic = "force-dynamic";

export default async function Home() {
  const [bills, stats, drafts] = await Promise.all([homeBills(), platformStats(), consultationDrafts()]);
  return <HomeClient bills={bills} stats={stats} drafts={drafts} />;
}
