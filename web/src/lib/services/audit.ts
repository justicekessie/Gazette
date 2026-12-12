import { db, type Tx } from "../db";

export async function audit(actorId: string | null, action: string, target: string, data: Record<string, unknown> = {}, tx: Tx = db) {
  await tx.auditEvent.create({ data: { actorId, action, target, data: JSON.stringify(data) } });
}
