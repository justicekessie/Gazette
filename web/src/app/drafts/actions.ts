"use server";
import { revalidatePath } from "next/cache";
import { currentUser } from "@/lib/auth";
import { DomainError, toResult, type ActionResult } from "@/lib/errors";
import * as drafts from "@/lib/services/drafts";
import * as gz from "@/lib/services/gazettement";

async function requireUser() {
  const u = await currentUser();
  if (!u) throw new DomainError("Please sign in with your Ghana Card first.", "forbidden");
  return u;
}

/** Run a draft service call and refresh the pages that show the draft. */
async function run<T>(slug: string | null, fn: (u: Awaited<ReturnType<typeof requireUser>>) => Promise<T>): Promise<ActionResult<T>> {
  const r = await toResult(async () => fn(await requireUser()));
  if (r.ok) {
    revalidatePath("/drafts");
    if (slug) { revalidatePath(`/drafts/${slug}`); revalidatePath(`/bills/${slug}`); }
  }
  return r;
}

export async function startDraftAction(title: string, summary: string): Promise<ActionResult<{ slug: string }>> {
  return run(null, async (u) => ({ slug: (await drafts.startDraft(u, { title, summary })).slug }));
}
export async function inviteCoSponsorAction(slug: string, userId: string) { return run(slug, (u) => drafts.inviteCoSponsor(u, slug, userId)); }
export async function respondSponsorAction(slug: string, accept: boolean) { return run(slug, (u) => drafts.respondToSponsorship(u, slug, accept)); }
export async function withdrawSponsorAction(slug: string) { return run(slug, (u) => drafts.withdrawSponsorship(u, slug)); }
export async function inviteMemberAction(slug: string, userId: string, role: string) { return run(slug, (u) => drafts.inviteMember(u, slug, userId, role)); }
export async function respondMemberAction(slug: string, accept: boolean, interest: string) { return run(slug, (u) => drafts.respondToMembership(u, slug, accept, interest)); }
export async function removeMemberAction(slug: string, memberId: string) { return run(slug, (u) => drafts.removeMember(u, slug, memberId)); }
export async function setVisibilityAction(slug: string, visibility: string) { return run(slug, (u) => drafts.setVisibility(u, slug, visibility)); }
export async function editClauseAction(slug: string, input: Parameters<typeof drafts.editDraftClause>[2]) { return run(slug, (u) => drafts.editDraftClause(u, slug, input)); }
export async function moveClauseAction(slug: string, key: string, direction: "up" | "down") { return run(slug, (u) => drafts.moveDraftClause(u, slug, key, direction)); }
export async function saveVersionAction(slug: string, label: string) { return run(slug, (u) => drafts.saveDraftVersion(u, slug, label)); }
export async function suggestAction(slug: string, input: Parameters<typeof drafts.suggestChange>[2]) { return run(slug, async (u) => { await drafts.suggestChange(u, slug, input); }); }
export async function decideSuggestionAction(slug: string, id: string, accept: boolean, reason: string) { return run(slug, (u) => drafts.decideSuggestion(u, id, accept, reason)); }
export async function withdrawSuggestionAction(slug: string, id: string) { return run(slug, (u) => drafts.withdrawSuggestion(u, id)); }
export async function commentAction(slug: string, input: Parameters<typeof drafts.addDraftComment>[2]) { return run(slug, async (u) => { await drafts.addDraftComment(u, slug, input); }); }
export async function resolveCommentAction(slug: string, id: string) { return run(slug, (u) => drafts.resolveDraftComment(u, id)); }
export async function updatePackAction(slug: string, input: Parameters<typeof drafts.updateDraftPack>[2]) { return run(slug, (u) => drafts.updateDraftPack(u, slug, input)); }
export async function openConsultationAction(slug: string, opens: string, closes: string) { return run(slug, (u) => drafts.openConsultation(u, slug, opens, closes)); }
export async function closeConsultationAction(slug: string) { return run(slug, (u) => drafts.closeConsultation(u, slug)); }
export async function setDraftStageAction(slug: string, stage: "drafting" | "readiness") { return run(slug, (u) => drafts.setDraftStage(u, slug, stage)); }
export async function respondConsultationAction(slug: string, proposalId: string, outcome: "adopted" | "partly_adopted" | "not_adopted", reason: string) { return run(slug, (u) => drafts.respondToConsultation(u, proposalId, outcome, reason)); }
export async function findCollaboratorsAction(slug: string, q: string) { return toResult(async () => drafts.findCollaborators(await requireUser(), slug, q)); }
export async function signOffAction(slug: string) { return run(slug, (u) => gz.signOff(u, slug)); }
export async function requestGazettementAction(slug: string) { return run(slug, async (u) => { await gz.requestGazettement(u, slug); }); }
export async function withdrawGazettementAction(slug: string) { return run(slug, (u) => gz.withdrawGazettement(u, slug)); }
