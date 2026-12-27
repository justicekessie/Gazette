/** Shared domain constants and types. Enum-like DB fields are validated against these. */

/** The two tracks a bill can be on. See docs/bill-lifecycle.md at the repository root. */
export const TRACKS = ["draft", "gazetted"] as const;
export type Track = (typeof TRACKS)[number];

export const BILL_TYPES = ["government", "private_member"] as const;
export type BillType = (typeof BILL_TYPES)[number];
export const BILL_TYPE_LABEL: Record<string, string> = { government: "Government bill", private_member: "Private member's bill" };

/** Who can see a Track A draft. Gazetted bills are always public. */
export const VISIBILITIES = ["private", "invited", "public"] as const;
export type Visibility = (typeof VISIBILITIES)[number];

interface StageDef { key: string; label: string }

/** Track A: drafting workspace, before the bill is before Parliament. */
export const DRAFT_STAGES = [
  { key: "drafting", label: "Drafting" },
  { key: "consultation", label: "Public consultation" },
  { key: "readiness", label: "Readiness check" },
  { key: "gazettement_requested", label: "Gazettement requested" },
] as const satisfies readonly StageDef[];

/** Track B: the House record, from Gazette notice to assent. */
export const HOUSE_STAGES = [
  { key: "gazetted", label: "Gazetted" },
  { key: "public_input", label: "Public input" },
  { key: "first_reading", label: "First reading" },
  { key: "committee", label: "Committee" },
  { key: "report_laid", label: "Report laid" },
  { key: "second_reading", label: "Second reading" },
  { key: "consideration", label: "Consideration" },
  { key: "third_reading", label: "Third reading" },
  { key: "passed", label: "Passed" },
  { key: "assent", label: "Assent" },
] as const satisfies readonly StageDef[];

export type DraftStage = (typeof DRAFT_STAGES)[number]["key"];
export type HouseStage = (typeof HOUSE_STAGES)[number]["key"];

/** Labels of the House stages, in order (used by steppers and the pipeline). */
export const STAGES = HOUSE_STAGES.map((s) => s.label);
export const STAGE_PUBLIC_INPUT: HouseStage = "public_input";

export function stagesFor(track: string): readonly StageDef[] {
  return track === "draft" ? DRAFT_STAGES : HOUSE_STAGES;
}

/** Position of a stage within its track, or -1 if the key does not belong to that track. */
export function stageIndex(stage: string, track = "gazetted"): number {
  return stagesFor(track).findIndex((s) => s.key === stage);
}

export function stageLabel(stage: string, track = "gazetted"): string {
  return stagesFor(track).find((s) => s.key === stage)?.label ?? stage;
}

export function isStage(stage: string, track: string): boolean {
  return stageIndex(stage, track) >= 0;
}

/** House stages up to and including `last`, for queries such as "still before the House". */
export function houseStagesThrough(last: HouseStage): HouseStage[] {
  const i = stageIndex(last);
  return HOUSE_STAGES.slice(0, i + 1).map((s) => s.key);
}

/** Minimum days between Gazette publication and first reading (Article 106(2)(b)), unless certified urgent. */
export const GAZETTE_NOTICE_DAYS = 14;

/** Verified capacities a person can hold, separate from their global office. */
export const AFFILIATION_KINDS = ["mp", "cso", "expert", "office"] as const;
export type AffiliationKind = (typeof AFFILIATION_KINDS)[number];
export const OFFICES = ["speaker", "first_deputy_speaker", "second_deputy_speaker", "majority_leader", "minority_leader", "committee_chair", "clerk"] as const;
export type Office = (typeof OFFICES)[number];
export const CAUCUSES = ["majority", "minority", "independent"] as const;

export const SPONSOR_ROLES = ["lead", "co"] as const;
export const MEMBER_ROLES = ["contributor", "reviewer"] as const;
export type MemberRole = (typeof MEMBER_ROLES)[number];

export const GAZETTEMENT_STATUS = ["submitted", "returned", "approved", "declined", "withdrawn", "published"] as const;
export const IDEA_STATUS = ["open", "adopted", "closed"] as const;

export const REGIONS = [
  "Greater Accra", "Ashanti", "Eastern", "Central", "Western", "Western North", "Volta", "Oti",
  "Northern", "Savannah", "North East", "Upper East", "Upper West", "Bono", "Bono East", "Ahafo",
] as const;
export type Region = (typeof REGIONS)[number];

export const ROLES = ["citizen", "clerk", "speaker", "leader", "moderator", "admin"] as const;
export type Role = (typeof ROLES)[number];

export const PROPOSAL_TYPES = ["keep", "amend", "delete", "insert"] as const;
export type ProposalType = (typeof PROPOSAL_TYPES)[number];

/** Replies are stored as proposals of this type, with parentId set. */
export const REPLY_TYPE = "reply";
/** How deep a reply thread can go below the proposal it starts from. */
export const REPLY_MAX_DEPTH = 4;

/** A person's view on a clause. USSD menus use the order of this list (1, 2, 3). */
export const VOTE_STANCES = ["support", "oppose", "unsure"] as const;
export type VoteStance = (typeof VOTE_STANCES)[number];
export const STANCE_LABEL: Record<VoteStance, string> = { support: "Support", oppose: "Oppose", unsure: "Unsure" };
export const VOTE_CHANNELS = ["web", "ussd", "sms"] as const;
export type VoteChannel = (typeof VOTE_CHANNELS)[number];

/**
 * Results are shown only for groups of at least this many people, so nobody's vote can be singled out.
 * A clause with fewer voters shows a count only; a region with fewer is folded into "other regions".
 */
export const MIN_GROUP_SIZE = 10;
/** A person can change the region they take part from at most this often. */
export const REGION_CHANGE_DAYS = 90;
/** Plain statement shown wherever results appear. */
export const OPINION_NOTICE = "These are the views of verified people who chose to take part. They are not a scientific poll and may not represent everyone in Ghana or in a region.";

export const PROPOSAL_STATUS_LABEL: Record<string, string> = {
  under_review: "Under review",
  adopted: "Adopted",
  partly_adopted: "Partly adopted",
  not_adopted: "Not adopted",
  withdrawn: "Withdrawn",
};

export const CR_STATUS_LABEL: Record<string, string> = { open: "Open", merged: "Merged", rejected: "Not adopted" };

export const DECISION_OUTCOMES = ["adopted", "adopted_with_edits", "not_adopted"] as const;
export type DecisionOutcome = (typeof DECISION_OUTCOMES)[number];
export const OUTCOME_LABEL: Record<string, string> = {
  adopted: "Adopted",
  adopted_with_edits: "Adopted with edits",
  not_adopted: "Not adopted",
};

export const REPORT_CATEGORIES = ["spam", "abuse", "personal_info", "off_topic", "other"] as const;
export type ReportCategory = (typeof REPORT_CATEGORIES)[number];
export const CATEGORY_LABEL: Record<string, string> = {
  spam: "Spam or advertising",
  abuse: "Abuse, hate or threats",
  personal_info: "Personal information about someone",
  off_topic: "Not about this clause",
  other: "Something else",
};

export interface ScreenFlag { category: ReportCategory; reason: string }

/** How urgent each kind of problem is when ordering the moderation queue. */
export const CATEGORY_SEVERITY: Record<string, number> = { abuse: 40, personal_info: 35, spam: 20, off_topic: 10, other: 10 };

/**
 * Ready-made reasons a moderator can start from. They are shown to the author, so they explain
 * the rule and what to do next, never who reported the proposal.
 */
export const REASON_TEMPLATES: Record<string, string[]> = {
  spam: [
    "This looks like advertising or a link unrelated to the bill. Proposals must be about the clause itself.",
    "This repeats the same text posted many times. Please support the existing proposal instead.",
  ],
  abuse: [
    "This attacks a person rather than the clause. Strong criticism of the bill is welcome; insults and threats are not.",
    "This uses language that demeans a group of people. Please restate your point about the clause without it.",
  ],
  personal_info: [
    "This includes a phone number, address or other details that identify someone. Please remove them and resubmit.",
  ],
  off_topic: [
    "This is not about this clause. Please post it on the clause it concerns, or as a general comment on the bill.",
  ],
  other: [
    "This breaks the participation rules. Please read the rules and resubmit if you can fix it.",
  ],
};

/** Moderation claims lapse after this long, so an item never stays locked to someone who left. */
export const CLAIM_MINUTES = 15;
/** Most items a moderator can decide in one bulk action. */
export const BULK_MAX = 50;

export const DISPLAY_MODES = ["region", "initials", "full"] as const;
export type DisplayMode = (typeof DISPLAY_MODES)[number];

export type FlagLevel = "conflict" | "warning" | "ok";
export interface CheckFlag {
  level: FlagLevel;
  title: string;
  explanation: string;
  /** Provisions the flag relies on, e.g. "Section 4(2)" or "Act 989". */
  sources: string[];
}

export const LIMITS = {
  reasonMin: 10,
  reasonMax: 1500,
  textMax: 4000,
  rationaleMin: 10,
  proposalsPerBillPerDay: 20,
  replyMin: 2,
  replyMax: 1000,
  repliesPerBillPerDay: 60,
  voteReasonMax: 280,
  /** Votes (new or changed) one person can cast in an hour, across all bills. */
  votesPerHour: 120,
} as const;

export function cap(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** Public label for a person, honouring their display choice. */
export function publicName(u: { displayMode: string; fullName: string | null; region: string; title?: string | null; organisation?: string | null; role?: string; deletedAt?: Date | null }): string {
  // Deleted accounts are anonymised (region cleared); their published contributions stay on the record.
  if (u.deletedAt || !u.region) return "Former participant";
  if (u.title) return u.title;
  if (u.organisation) return `Verified organisation · ${u.organisation}`;
  if (u.displayMode === "full" && u.fullName) return `${u.fullName} · ${u.region}`;
  if (u.displayMode === "initials" && u.fullName) {
    const parts = u.fullName.trim().split(/\s+/);
    const label = parts.length > 1 ? `${parts[0]} ${parts[parts.length - 1][0]}.` : parts[0];
    return `${label} · ${u.region}`;
  }
  return `Participant · ${u.region}`;
}
