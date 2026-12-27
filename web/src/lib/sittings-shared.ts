/** Labels for sittings, safe to use in the browser. */
export const ITEM_KINDS = ["prayers", "announcements", "statement", "question", "paper", "bill", "motion", "backbench", "other"] as const;
export type ItemKind = (typeof ITEM_KINDS)[number];
export const ITEM_KIND_LABEL: Record<string, string> = {
  prayers: "Prayers", announcements: "Communication from the Speaker", statement: "Statement", question: "Questions",
  paper: "Laying of papers", bill: "Bill", motion: "Motion", backbench: "Backbench business", other: "Other business",
};
export const OUTCOMES = ["pending", "taken", "deferred", "not_reached", "withdrawn"] as const;
export const OUTCOME_TEXT: Record<string, string> = { pending: "Not yet recorded", taken: "Taken", deferred: "Deferred", not_reached: "Not reached", withdrawn: "Withdrawn" };
export const SITTING_STATUS = ["scheduled", "held", "adjourned", "cancelled"] as const;
export const PAPER_KINDS = ["committee_report", "minority_statement", "memorandum", "other"] as const;
export const PAPER_KIND_LABEL: Record<string, string> = { committee_report: "Committee report", minority_statement: "Minority statement", memorandum: "Memorandum", other: "Paper" };

