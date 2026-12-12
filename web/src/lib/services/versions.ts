import type { Tx } from "../db";
import { canonicalJson, sha256 } from "../crypto";

export async function snapshotClauses(tx: Tx, billId: string) {
  const clauses = await tx.clause.findMany({ where: { billId }, orderBy: { order: "asc" }, select: { key: true, num: true, part: true, heading: true, text: true } });
  return clauses;
}

/** Hash covers the bill, version number, previous hash and full clause snapshot. */
export function versionHash(billSlug: string, number: string, prevHash: string | null, snapshot: unknown): string {
  return sha256(canonicalJson({ bill: billSlug, number, prevHash, snapshot }));
}

export function nextVersion(current: string): string {
  const [maj, min] = current.split(".").map(Number);
  return `${maj}.${(min || 0) + 1}`;
}

export async function recordVersion(tx: Tx, bill: { id: string; slug: string }, number: string, source: string, change?: { clauseKey: string; oldText: string; newText: string }) {
  const prev = await tx.billVersion.findFirst({ where: { billId: bill.id }, orderBy: { createdAt: "desc" } });
  const snapshot = await snapshotClauses(tx, bill.id);
  const hash = versionHash(bill.slug, number, prev?.hash ?? null, snapshot);
  return tx.billVersion.create({
    data: { billId: bill.id, number, snapshot: JSON.stringify(snapshot), hash, prevHash: prev?.hash ?? null, source, ...change },
  });
}

/** Recompute the chain to detect tampering. */
export async function verifyChain(tx: Tx, bill: { id: string; slug: string }): Promise<{ valid: boolean; brokenAt?: string }> {
  const versions = await tx.billVersion.findMany({ where: { billId: bill.id }, orderBy: { createdAt: "asc" } });
  let prev: string | null = null;
  for (const v of versions) {
    if (v.prevHash !== prev || versionHash(bill.slug, v.number, prev, JSON.parse(v.snapshot)) !== v.hash) return { valid: false, brokenAt: v.number };
    prev = v.hash;
  }
  return { valid: true };
}
