import { deliverWhatsApp } from "@/lib/services/whatsapp";
import { safeEqual } from "@/lib/crypto";
import { sendClosingReminders } from "@/lib/services/notifications";
import { purgeStaleIdentityData } from "@/lib/services/account";
import { anchorChain } from "@/lib/services/governance";
import { dispatchSms, purgeChannelData } from "@/lib/services/phone";
import { drainEmail, purgeEmailData, sendEmailDigests } from "@/lib/services/email";
import { drainPush, purgePushData } from "@/lib/services/push";

export const dynamic = "force-dynamic";
// Room to drain the email queue (digests) in one run; drainEmail stops itself after 240 s.
export const maxDuration = 300;

/**
 * Daily "public input closes soon" reminders, email digests and sending, and stale data clean-up, called by Vercel Cron (see vercel.json).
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
  // SMS: send the closing reminders just queued, retry earlier failures, drop old USSD sessions and texts.
  const sms = await dispatchSms();
  const channels = await purgeChannelData();
  const whatsapp = await deliverWhatsApp();
  // Email: daily/weekly digests, then everything queued (closing reminders, digests, retries).
  const digests = await sendEmailDigests();
  const email = await drainEmail();
  const emailPurged = await purgeEmailData();
  // Push: send anything a request could not (the closing reminders just queued, and earlier retries).
  const push = await drainPush();
  const pushPurged = await purgePushData();
  const anchor = await anchorChain();
  return Response.json({ whatsapp, sent, purged, sms, channels, digests, email, emailPurged, push, pushPurged, anchored: anchor.created });
}
