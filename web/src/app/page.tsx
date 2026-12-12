import { homeBills, platformStats } from "@/lib/queries";
import { HomeClient } from "./HomeClient";

export const dynamic = "force-dynamic";

export default async function Home() {
  const [bills, stats] = await Promise.all([homeBills(), platformStats()]);
  return <HomeClient bills={bills} stats={stats} />;
}
