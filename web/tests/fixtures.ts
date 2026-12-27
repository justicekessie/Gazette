import { db } from "@/lib/db";
import { hmac } from "@/lib/crypto";
import { recordVersion } from "@/lib/services/versions";

let n = 0;
export async function reset() {
  // The audit log refuses DELETE (append-only); wiping a whole database uses TRUNCATE instead.
  await db.$executeRawUnsafe(`TRUNCATE "AuditEvent"`); await db.pushOutbox.deleteMany(); await db.pushSubscription.deleteMany(); await db.emailOutbox.deleteMany(); await db.emailSettings.deleteMany(); await db.smsOutbox.deleteMany(); await db.ussdSession.deleteMany(); await db.phoneContact.deleteMany(); await db.notification.deleteMany(); await db.follow.deleteMany(); await db.appeal.deleteMany(); await db.report.deleteMany(); await db.decision.deleteMany(); await db.changeRequestProposal.deleteMany();
  await db.changeRequest.deleteMany(); await db.aICheckRun.deleteMany(); await db.support.deleteMany(); await db.proposal.deleteMany();
  await db.appointment.deleteMany(); await db.theme.deleteMany(); await db.billVersion.deleteMany(); await db.plainSummary.deleteMany(); await db.clause.deleteMany();
  await db.minorityStatement.deleteMany(); await db.billIdea.deleteMany(); await db.gazettementRequest.deleteMany(); await db.gazetteNotice.deleteMany(); await db.stageEvent.deleteMany();
  await db.draftComment.deleteMany(); await db.draftSuggestion.deleteMany(); await db.billMember.deleteMany(); await db.sponsorship.deleteMany(); await db.affiliation.deleteMany();
  await db.sitting.deleteMany(); await db.paperLaid.deleteMany(); await db.committeeSitting.deleteMany(); await db.ruling.deleteMany(); await db.businessNotice.deleteMany();
  await db.businessStatement.deleteMany(); await db.whipNotice.deleteMany(); await db.qualityReview.deleteMany(); await db.takedownRequest.deleteMany(); await db.roleChangeRequest.deleteMany();
  await db.dataRequest.deleteMany(); await db.chainAnchor.deleteMany(); await db.setting.deleteMany(); await db.opsLog.deleteMany(); await db.lawWork.deleteMany();
  await db.bill.deleteMany(); await db.session.deleteMany(); await db.recoveryCode.deleteMany(); await db.verificationChallenge.deleteMany(); await db.user.deleteMany();
  await db.referenceDoc.deleteMany();
}

export async function user(role = "citizen", extra: Record<string, string> = {}) {
  n++;
  return db.user.create({ data: { ghanaCardHash: hmac(`card-${n}-${Math.random()}`), phoneHash: hmac(`p${n}`), region: "Ashanti", role, ...extra } });
}

export async function bill(opts: { open?: boolean } = {}) {
  const open = opts.open ?? true;
  const day = 86_400_000;
  const b = await db.bill.create({
    data: {
      slug: `bill-${++n}`, title: "Public Data Access Bill, 2026", summary: "Test bill", sponsor: "Minister", committee: "Committee",
      stage: open ? "public_input" : "committee", gazettedAt: new Date(Date.now() - 5 * day), firstReadingAt: new Date(Date.now() + 10 * day),
      inputOpensAt: new Date(Date.now() - 5 * day), inputClosesAt: new Date(Date.now() + (open ? 10 : -1) * day),
      clauses: {
        create: [
          { key: "s1", num: 1, part: "Part I", heading: "Duty to publish", order: 0, text: "(1) A public institution shall publish datasets within ninety days. (2) Datasets shall be published in an open, machine-readable format." },
          { key: "s2", num: 2, part: "Part I", heading: "Fees", order: 1, text: "A public institution may charge a reasonable fee for access to a dataset published under section 1." },
          { key: "s3", num: 3, part: "Part I", heading: "Requests", order: 2, text: "A person may request a dataset and the institution shall respond within thirty days of receipt of the request." },
        ],
      },
    },
  });
  await db.$executeRaw`UPDATE "Clause" SET "gazettedText" = "text" WHERE "billId" = ${b.id}`;
  await recordVersion(db, b, "1.0", "gazette");
  return b;
}

/** A verified MP (Track A drafts need one). */
export async function mpUser(name = "Hon. Test Member", caucus = "majority", extra: Record<string, string> = {}) {
  const u = await user("citizen", { fullName: name, displayMode: "full", ...extra });
  await db.affiliation.create({ data: { userId: u.id, kind: "mp", detail: `${name} Central`, extra: caucus, verifiedAt: new Date() } });
  return u;
}

/** A verified CSO or expert. */
export async function affiliated(kind: "cso" | "expert", name: string) {
  const u = await user("citizen", { fullName: name, displayMode: "full" });
  await db.affiliation.create({ data: { userId: u.id, kind, detail: kind === "cso" ? `${name} Network` : "Public finance", verifiedAt: new Date() } });
  return u;
}
