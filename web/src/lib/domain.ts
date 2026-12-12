/** Shared domain constants and types. Enum-like DB fields are validated against these. */

export const STAGES = [
  "Gazetted",
  "Public input",
  "Committee",
  "Drafting",
  "Merge review",
  "Consideration",
  "Passed",
  "Assent",
] as const;
export const STAGE_PUBLIC_INPUT = 1;

export const REGIONS = [
  "Greater Accra", "Ashanti", "Eastern", "Central", "Western", "Western North", "Volta", "Oti",
  "Northern", "Savannah", "North East", "Upper East", "Upper West", "Bono", "Bono East", "Ahafo",
] as const;
export type Region = (typeof REGIONS)[number];

export const ROLES = ["citizen", "clerk", "speaker", "moderator", "admin"] as const;
export type Role = (typeof ROLES)[number];

export const PROPOSAL_TYPES = ["keep", "amend", "delete", "insert"] as const;
export type ProposalType = (typeof PROPOSAL_TYPES)[number];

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
} as const;

export function cap(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** Public label for a person, honouring their display choice. */
export function publicName(u: { displayMode: string; fullName: string | null; region: string; title?: string | null; organisation?: string | null; role?: string }): string {
  if (u.title) return u.title;
  if (u.organisation) return `Verified organisation · ${u.organisation}`;
  if (u.displayMode === "full" && u.fullName) return `${u.fullName} · ${u.region}`;
  if (u.displayMode === "initials" && u.fullName) {
    const parts = u.fullName.trim().split(/\s+/);
    const label = parts.length > 1 ? `${parts[0]} ${parts[parts.length - 1][0]}.` : parts[0];
    return `${label} · ${u.region}`;
  }
  return `Verified citizen · ${u.region}`;
}
