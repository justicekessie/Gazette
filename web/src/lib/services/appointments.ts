import type { User } from "@prisma/client";
import { db } from "../db";
import { DomainError } from "../errors";
import { canAppoint, require } from "../permissions";
import { audit } from "./audit";

export async function appointDrafter(by: User, input: { userId: string; billSlug: string; days: number }) {
  require(canAppoint(by), "Only the Speaker or leadership can appoint drafters.");
  const bill = await db.bill.findUnique({ where: { slug: input.billSlug } });
  if (!bill) throw new DomainError("Bill not found.", "not_found");
  const user = await db.user.findUnique({ where: { id: input.userId } });
  if (!user) throw new DomainError("Person not found.", "not_found");
  if (user.role !== "citizen") throw new DomainError("Officials already have the access their role allows.");
  const days = Math.min(Math.max(Math.round(input.days), 1), 180);
  const a = await db.appointment.create({
    data: { userId: user.id, billId: bill.id, appointedById: by.id, expiresAt: new Date(Date.now() + days * 86_400_000) },
  });
  await audit(by.id, "appointment.create", `appointment:${a.id}`, { bill: bill.slug, user: user.id, days });
  return a;
}

export async function revokeAppointment(by: User, appointmentId: string) {
  require(canAppoint(by), "Only the Speaker or leadership can revoke appointments.");
  const a = await db.appointment.update({ where: { id: appointmentId }, data: { revokedAt: new Date() } });
  await audit(by.id, "appointment.revoke", `appointment:${a.id}`);
}
