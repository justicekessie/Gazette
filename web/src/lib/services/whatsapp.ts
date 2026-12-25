import { db } from "../db";
import { hmac, seal, unseal } from "../crypto";
import { normalisePhone } from "../identity/provider";

export function whatsappEnabled() {
  return !!(
    process.env.WHATSAPP_TOKEN &&
    /^\d+$/.test(process.env.WHATSAPP_NUMBER_ID ?? "") &&
    process.env.WHATSAPP_TEMPLATE &&
    /^v\d+\.\d+$/.test(process.env.WHATSAPP_API_VERSION ?? "") &&
    process.env.DEMO_MODE !== "true" &&
    process.env.IDENTITY_PROVIDER === "gateway"
  );
}
export async function setWhatsapp(userId: string, input: string | null) {
  if (input === null) {
    await db.whatsAppPreference.deleteMany({ where: { userId } });
    return true;
  }
  const phone = normalisePhone(input);
  if (!phone || !whatsappEnabled()) return false;
  const user = await db.user.findUnique({ where: { id: userId }, select: { phoneHash: true, deletedAt: true } });
  if (!user || user.deletedAt || user.phoneHash !== hmac(phone)) return false;
  const now = new Date();
  const data = { phoneEnc: seal(phone), consentedAt: now, through: now };
  await db.whatsAppPreference.upsert({ where: { userId }, create: { userId, ...data }, update: data });
  return true;
}

// A single approved template carries counts only. Political preferences stay in Ghazette.
export async function deliverWhatsApp(budget = 20000) {
  let sent = 0,
    failed = 0;
  if (!whatsappEnabled()) return { sent, failed };
  const until = Date.now() + budget;
  const cutoff = new Date();
  const prefs = await db.whatsAppPreference.findMany({
    where: { through: { lt: cutoff }, user: { deletedAt: null } },
    orderBy: { through: "asc" },
    take: 500,
  });
  for (const p of prefs) {
    if (Date.now() >= until) break;
    const counts = await db.notification.groupBy({
      by: ["type"],
      where: {
        userId: p.userId,
        createdAt: { gt: p.through, lte: cutoff },
        type: { in: ["bill_updated", "input_closing", "proposal_decided"] },
      },
      _count: true,
    });
    const claim = await db.whatsAppPreference.updateMany({
      where: { userId: p.userId, through: p.through, consentedAt: p.consentedAt },
      data: { through: cutoff },
    });
    if (!claim.count || !counts.length) continue;
    try {
      const phone = unseal(p.phoneEnc);
      const active = await db.whatsAppPreference.findFirst({
        where: { userId: p.userId, through: cutoff, user: { phoneHash: hmac(phone), deletedAt: null } },
      });
      if (!active) continue;
      const parameters = ["input_closing", "bill_updated", "proposal_decided"].map((type) => ({
        type: "text",
        text: String(counts.find((c) => c.type === type)?._count ?? 0),
      }));
      const response = await fetch(
        "https://graph.facebook.com/" +
          process.env.WHATSAPP_API_VERSION +
          "/" +
          process.env.WHATSAPP_NUMBER_ID +
          "/messages",
        {
          method: "POST",
          redirect: "error",
          signal: AbortSignal.timeout(5000),
          headers: { Authorization: "Bearer " + process.env.WHATSAPP_TOKEN, "Content-Type": "application/json" },
          body: JSON.stringify({
            messaging_product: "whatsapp",
            to: "233" + phone.slice(1),
            type: "template",
            template: {
              name: process.env.WHATSAPP_TEMPLATE,
              language: { code: "en_US" },
              components: [{ type: "body", parameters }],
            },
          }),
        },
      );
      if (!response.ok || !(await response.json()).messages?.[0]?.id) throw new Error("Delivery failed");
      sent++;
    } catch {
      failed++;
      await db.whatsAppPreference.updateMany({
        where: { userId: p.userId, through: cutoff, consentedAt: p.consentedAt },
        data: { through: p.through },
      });
    }
  }
  return { sent, failed };
}
