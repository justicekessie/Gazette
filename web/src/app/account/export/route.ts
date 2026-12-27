import { currentUser } from "@/lib/auth";
import { exportAccountData } from "@/lib/services/account";

export const dynamic = "force-dynamic";

/** Right of access: everything we hold about the signed-in person, as a JSON download. */
export async function GET() {
  const me = await currentUser();
  if (!me) return new Response("Please sign in first.", { status: 401 });
  const data = await exportAccountData(me.id);
  const day = new Date().toISOString().slice(0, 10);
  return new Response(JSON.stringify(data, null, 2), {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="ghazette-my-data-${day}.json"`,
      "Cache-Control": "no-store",
    },
  });
}
