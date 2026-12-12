"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { cookies } from "next/headers";
import { currentUser, setSessionCookie, clearSessionCookie, demoMode, SESSION_COOKIE } from "@/lib/auth";
import { db } from "@/lib/db";
import { hmac } from "@/lib/crypto";
import { DomainError, toResult, type ActionResult } from "@/lib/errors";
import type { CheckFlag } from "@/lib/domain";
import { DEMO_ACCOUNTS } from "@/lib/demo";
import { completeVerification, createSession, endSession, setDisplayMode, startVerification } from "@/lib/services/identity";
import { createProposal, toggleSupport, type NewProposal } from "@/lib/services/proposals";
import { openChangeRequest, runChecks, type NewChangeRequest } from "@/lib/services/drafting";
import { decideChangeRequest, type DecisionInput } from "@/lib/services/merge";
import { appointDrafter, revokeAppointment } from "@/lib/services/appointments";
import { latestNotifications, markAllRead, markRead, toggleFollow } from "@/lib/services/notifications";
import { appealRemoval, decideAppeal, moderateProposal, reportProposal, type ModerationAction } from "@/lib/services/moderation";

async function requireUser() {
  const u = await currentUser();
  if (!u) throw new DomainError("Please sign in with your Ghana Card first.", "forbidden");
  return u;
}

/* ---------- identity ---------- */
export async function startSignIn(card: string, phone: string): Promise<ActionResult<{ challengeId: string; devCode?: string }>> {
  return toResult(() => startVerification(card, phone));
}

export async function completeSignIn(challengeId: string, code: string): Promise<ActionResult<{ isNew: boolean }>> {
  return toResult(async () => {
    const r = await completeVerification(challengeId, code);
    await setSessionCookie(r.token);
    return { isNew: r.isNew };
  });
}

export async function chooseDisplay(mode: string): Promise<ActionResult> {
  return toResult(async () => { await setDisplayMode((await requireUser()).id, mode); return undefined; });
}

export async function signOut() {
  const jar = await cookies();
  await endSession(jar.get(SESSION_COOKIE)?.value);
  await clearSessionCookie();
  redirect("/");
}

/** Demo mode only: sign in as a seeded account without NIA verification. */
export async function demoSignIn(formData: FormData) {
  if (!demoMode()) throw new Error("Demo sign-in is disabled");
  const card = String(formData.get("card"));
  if (!DEMO_ACCOUNTS.some((a) => a.card === card)) throw new Error("Unknown demo account");
  const next = String(formData.get("next") || "");
  // Show setup problems on the demo page instead of a generic server error.
  let hash: string;
  try {
    hash = hmac(card);
  } catch {
    redirect(`/demo?error=secret`);
  }
  const user = await db.user.findUnique({ where: { ghanaCardHash: hash } });
  if (!user) redirect(`/demo?error=missing${next ? `&next=${encodeURIComponent(next)}` : ""}`);
  await setSessionCookie(await createSession(user.id));
  const home: Record<string, string> = { clerk: "/merge", speaker: "/dashboard", leader: "/dashboard", moderator: "/moderation" };
  redirect(next.startsWith("/") ? next : home[user.role] ?? "/");
}

/* ---------- public input ---------- */
export async function submitProposal(input: NewProposal): Promise<ActionResult<{ id: string; held: boolean }>> {
  const r = await toResult(async () => {
    const p = await createProposal(await requireUser(), input);
    return { id: p.id, held: p.moderation === "held" };
  });
  if (r.ok) revalidatePath(`/bills/${input.billSlug}`);
  return r;
}

export async function supportProposal(proposalId: string, billSlug: string): Promise<ActionResult<{ supported: boolean; count: number }>> {
  const r = await toResult(async () => toggleSupport(await requireUser(), proposalId));
  if (r.ok) revalidatePath(`/bills/${billSlug}`);
  return r;
}

/* ---------- drafting ---------- */
export async function runDraftChecks(billSlug: string, clauseKey: string, text: string): Promise<ActionResult<{ checkRunId: string; engine: string; model: string | null; flags: CheckFlag[] }>> {
  return toResult(async () => runChecks(await requireUser(), billSlug, clauseKey, text));
}

export async function submitChangeRequest(input: NewChangeRequest): Promise<ActionResult<{ code: string }>> {
  const r = await toResult(async () => ({ code: (await openChangeRequest(await requireUser(), input)).code }));
  if (r.ok) { revalidatePath(`/drafting/${input.billSlug}`); revalidatePath("/merge"); revalidatePath(`/bills/${input.billSlug}`); }
  return r;
}

/* ---------- merge panel ---------- */
export async function decide(input: DecisionInput & { billSlug: string }): Promise<ActionResult<{ version: string; supporters: number }>> {
  const r = await toResult(async () => {
    const res = await decideChangeRequest(await requireUser(), input);
    return { version: res.version, supporters: res.supporters };
  });
  if (r.ok) { revalidatePath("/merge"); revalidatePath(`/bills/${input.billSlug}`); revalidatePath("/dashboard"); }
  return r;
}

/* ---------- leadership ---------- */
export async function appoint(userId: string, billSlug: string, days: number): Promise<ActionResult> {
  const r = await toResult(async () => { await appointDrafter(await requireUser(), { userId, billSlug, days }); return undefined; });
  if (r.ok) revalidatePath("/dashboard");
  return r;
}

export async function revoke(appointmentId: string): Promise<ActionResult> {
  const r = await toResult(async () => { await revokeAppointment(await requireUser(), appointmentId); return undefined; });
  if (r.ok) revalidatePath("/dashboard");
  return r;
}

/* ---------- notifications ---------- */
export async function loadNotifications(): Promise<ActionResult<{ unread: number; items: { id: string; title: string; body: string; link: string; read: boolean; createdAt: string }[] }>> {
  return toResult(async () => {
    const r = await latestNotifications((await requireUser()).id);
    return { unread: r.unread, items: r.items.map((n) => ({ id: n.id, title: n.title, body: n.body, link: n.link, read: !!n.readAt, createdAt: n.createdAt.toISOString() })) };
  });
}

export async function readAllNotifications(): Promise<ActionResult> {
  const r = await toResult(async () => { await markAllRead((await requireUser()).id); return undefined; });
  if (r.ok) revalidatePath("/notifications");
  return r;
}

export async function readNotification(id: string): Promise<ActionResult> {
  return toResult(async () => { await markRead((await requireUser()).id, id); return undefined; });
}

export async function followBillAction(billSlug: string): Promise<ActionResult<{ following: boolean }>> {
  const r = await toResult(async () => toggleFollow(await requireUser(), billSlug));
  if (r.ok) revalidatePath(`/bills/${billSlug}`);
  return r;
}

/* ---------- moderation ---------- */
export async function reportAction(proposalId: string, category: string, note: string, billSlug: string): Promise<ActionResult> {
  const r = await toResult(async () => { await reportProposal(await requireUser(), proposalId, category, note); return undefined; });
  if (r.ok) { revalidatePath(`/bills/${billSlug}`); revalidatePath("/moderation"); }
  return r;
}

export async function moderateAction(proposalId: string, action: ModerationAction, category: string, reason: string, billSlug: string): Promise<ActionResult> {
  const r = await toResult(async () => { await moderateProposal(await requireUser(), proposalId, action, category, reason); return undefined; });
  if (r.ok) { revalidatePath("/moderation"); revalidatePath(`/bills/${billSlug}`); }
  return r;
}

export async function appealAction(proposalId: string, text: string, billSlug: string): Promise<ActionResult> {
  const r = await toResult(async () => { await appealRemoval(await requireUser(), proposalId, text); return undefined; });
  if (r.ok) { revalidatePath(`/bills/${billSlug}`); revalidatePath("/moderation"); }
  return r;
}

export async function decideAppealAction(appealId: string, outcome: "upheld" | "overturned", reason: string): Promise<ActionResult> {
  const r = await toResult(async () => { await decideAppeal(await requireUser(), appealId, outcome, reason); return undefined; });
  if (r.ok) revalidatePath("/moderation");
  return r;
}
