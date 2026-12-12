import type { User } from "@prisma/client";
import { db } from "../db";
import { DomainError } from "../errors";
import { canAppoint, ensure } from "../permissions";
import { audit } from "./audit";
import { notify } from "./notifications";

export async function appointDrafter(by: User, input: { userId: string; billSlug: string; days: number }) {
  ensure(canAppoint(by), "Only the Speaker or leadership can appoint drafters.");
  const bill = await db.bill.findUnique({ where: { slug: input.billSlug } });
  if (!bill) throw new DomainError("Bill not found.", "not_found");
  const user = await db.user.findUnique({ where: { id: input.userId } });
  if (!user) throw new DomainError("Person not found.", "not_found");
  if (user.role !== "citizen") throw new DomainError("Officials already have the access their role allows.");
  const days = Math.min(Math.max(Math.round(input.days), 1), 180);
  const a = await db.appointment.create({
    data: { userId: user.id, billId: bill.id, appointedById: by.id, expiresAt: new Date(Date.now() + days * 86_400_000) },
  });
  await notify(db, [user.id], {
    type: "appointment", link: `/drafting/${bill.slug}`,
    title: "You have been appointed as a drafter", body: `${bill.title}, until ${a.expiresAt.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}.`,
  });
  await audit(by.id, "appointment.create", `appointment:${a.id}`, { bill: bill.slug, user: user.id, days });
  return a;
}

export async function revokeAppointment(by: User, appointmentId: string) {
  ensure(canAppoint(by), "Only the Speaker or leadership can revoke appointments.");
  const a = await db.appointment.update({ where: { id: appointmentId }, data: { revokedAt: new Date() }, include: { bill: true } });
  await notify(db, [a.userId], { type: "appointment", link: `/bills/${a.bill.slug}`, title: "Drafting appointment ended", body: `Your drafting access to ${a.bill.title} has been revoked.` });
  await audit(by.id, "appointment.revoke", `appointment:${a.id}`);
}
