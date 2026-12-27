import { db } from "@/lib/db";
import { currentUser } from "@/lib/auth";
import { canSeeBill } from "@/lib/permissions";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * A bill's public wording, as plain data, so it can be read again with no signal.
 *
 * The page itself cannot be saved and re-opened offline: it is a React application, and once the
 * network is gone it cannot fetch the code for its own routes. This is the bill as text instead,
 * which public/offline.html renders without needing anything from the network.
 *
 * Nothing here belongs to a person: no votes, no proposals, no names. What a reader saved is on
 * their own device, and which bills they read is cleared when they sign out (see public/sw.js).
 */
export async function GET(req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const bill = await db.bill.findUnique({
    where: { slug },
    select: {
      id: true, slug: true, title: true, summary: true, sponsor: true, track: true, visibility: true,
      currentVersion: true, inputClosesAt: true,
      clauses: { orderBy: { num: "asc" }, select: { key: true, num: true, part: true, heading: true, text: true } },
    },
  });
  if (!bill || !(await canSeeBill(await currentUser(), bill))) return new Response("Bill not found.", { status: 404 });
  return Response.json({
    slug: bill.slug,
    title: bill.title,
    summary: bill.summary,
    sponsor: bill.sponsor,
    version: bill.currentVersion,
    closesAt: bill.inputClosesAt?.toISOString() ?? null,
    savedAt: new Date().toISOString(),
    clauses: bill.clauses,
  }, { headers: { "Cache-Control": "private, max-age=300" } });
}
