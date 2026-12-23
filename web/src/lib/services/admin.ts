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
