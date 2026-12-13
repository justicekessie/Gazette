import { safeEqual } from "@/lib/crypto";
import { sendClosingReminders } from "@/lib/services/notifications";
import { purgeStaleIdentityData } from "@/lib/services/account";

export const dynamic = "force-dynamic";

/**
 * Daily "public input closes soon" reminders and stale identity data clean-up, called by Vercel Cron (see vercel.json).
 * Vercel sends `Authorization: Bearer <CRON_SECRET>` when CRON_SECRET is set in the project.
 * Without CRON_SECRET configured, the route refuses every request.
 */
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  const auth = req.headers.get("authorization") ?? "";
  if (!secret || !safeEqual(auth, `Bearer ${secret}`)) return new Response("Unauthorized", { status: 401 });
  const sent = await sendClosingReminders();
  // Daily data minimisation (Act 843): drop old sign-in challenges and expired sessions.
  const purged = await purgeStaleIdentityData();
  return Response.json({ sent, purged });
}
