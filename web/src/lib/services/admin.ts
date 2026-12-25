import { db } from "../db";
import { DomainError } from "../errors";

// Resolve the session from the cookie in the server page. Never accept a role from the browser.
export async function adminOverview(userId: string, sessionId: string) {
  const session = await db.session.findFirst({
    where: {
      id: sessionId,
      userId,
      expiresAt: { gt: new Date() },
      mfaAt: { not: null },
      mfaMethod: { in: ["setup", "totp", "recovery"] },
      user: { role: "admin", deletedAt: null },
    },
    select: { id: true },
  });
  if (!session) throw new DomainError("Administrator access required.", "forbidden");
  const [accounts, registered, locked, mfa, bills, held, reports, appeals] = await db.$transaction([
    db.user.count({ where: { deletedAt: null } }),
    db.passwordLogin.count(),
    db.passwordLogin.count({ where: { lockedUntil: { gt: new Date() } } }),
    db.user.count({ where: { deletedAt: null, totpEnabledAt: { not: null } } }),
    db.bill.count({ where: { track: "gazetted" } }),
    db.proposal.count({ where: { moderation: "held" } }),
    db.report.count({ where: { resolvedAt: null } }),
    db.appeal.count({ where: { status: "open" } }),
  ]);
  return { accounts, registered, locked, mfa, bills, held, reports, appeals };
}

/**
 * Read-only detail for the administration page. Call only after adminOverview() has confirmed an
 * administrator session: it does no access check of its own.
 */
export async function adminDetails() {
  const { verifyAuditChain } = await import("./audit");
  const { emailEnabled } = await import("../email/sender");
  const { phoneChannelsEnabled } = await import("../channels/gateway");
  const { openaiConfigured } = await import("../ai/openai");
  const { aiConfigured } = await import("../ai/claude");
  const roles = ["citizen", "clerk", "speaker", "leader", "moderator", "admin"] as const;
  const [byRole, mfaByRole, mps, mpsMfa, email, sms, chain, recent, escalated, since] = await Promise.all([
    db.user.groupBy({ by: ["role"], where: { deletedAt: null }, _count: { _all: true } }),
    db.user.groupBy({ by: ["role"], where: { deletedAt: null, totpEnabledAt: { not: null } }, _count: { _all: true } }),
    db.user.count({ where: { deletedAt: null, affiliations: { some: { kind: "mp", verifiedAt: { not: null }, revokedAt: null } } } }),
    db.user.count({ where: { deletedAt: null, totpEnabledAt: { not: null }, affiliations: { some: { kind: "mp", verifiedAt: { not: null }, revokedAt: null } } } }),
    db.emailOutbox.groupBy({ by: ["status"], _count: { _all: true } }),
    db.smsOutbox.groupBy({ by: ["status"], _count: { _all: true } }),
    verifyAuditChain(),
    db.auditEvent.findMany({ orderBy: { seq: "desc" }, take: 6, select: { seq: true, action: true, target: true, createdAt: true } }),
    db.proposal.findMany({ where: { escalatedAt: { not: null }, moderation: { in: ["held", "visible"] } }, orderBy: { escalatedAt: "asc" }, take: 5, select: { id: true, reason: true, escalationNote: true, escalatedAt: true, bill: { select: { title: true } } } }),
    Promise.resolve(new Date(Date.now() - 7 * 86_400_000)),
  ]);
  const [newUsers, proposals, removed] = await Promise.all([
    db.user.count({ where: { createdAt: { gte: since }, verifiedAt: { not: null } } }),
    db.proposal.count({ where: { createdAt: { gte: since }, parentId: null } }),
    db.proposal.count({ where: { moderatedAt: { gte: since }, moderation: "removed" } }),
  ]);
  const n = (rows: { role?: string; status?: string; _count: { _all: number } }[], k: string) => rows.find((r) => (r.role ?? r.status) === k)?._count._all ?? 0;
  return {
    roles: roles.map((r) => ({ role: r, people: n(byRole, r), mfa: n(mfaByRole, r) })),
    mps: { people: mps, mfa: mpsMfa },
    services: [
      { name: "Database", ok: true, note: "Connected" },
      { name: "Email", ok: emailEnabled(), note: emailEnabled() ? `${n(email, "queued")} queued · ${n(email, "failed")} failed` : "Not configured" },
      { name: "SMS and USSD", ok: phoneChannelsEnabled(), note: phoneChannelsEnabled() ? `${n(sms, "queued")} queued · ${n(sms, "failed")} failed` : "Not configured" },
      { name: "WhatsApp", ok: !!process.env.WHATSAPP_TOKEN, note: process.env.WHATSAPP_TOKEN ? "Configured" : "Not configured" },
      { name: "AI review", ok: aiConfigured(), note: aiConfigured() ? "Claude" : "Rule-based checks only" },
      { name: "Plain summaries", ok: openaiConfigured(), note: openaiConfigured() ? "Configured" : "Not configured" },
      { name: "Error monitoring", ok: !!process.env.SENTRY_DSN, note: process.env.SENTRY_DSN ? "Sentry" : "Not configured" },
    ],
    chain,
    recent: recent.map((e) => ({ ...e, createdAt: e.createdAt.toISOString() })),
    escalated: escalated.map((p) => ({ id: p.id, reason: p.reason, note: p.escalationNote, at: p.escalatedAt!.toISOString(), bill: p.bill.title })),
    week: { newUsers, proposals, removed },
  };
}
