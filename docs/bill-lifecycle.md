# Bill lifecycle: two tracks

Full proposal and decisions: [Role toolsets and bill lifecycle proposal](https://claude.ai/artifact/6eEzK8LF8CmT8mUpX9B1Li) (accepted 12 December 2026).

Every bill sits on one of two tracks (`Bill.track`):

| Track | Key | What it is | Stages (`Bill.stage`) |
| --- | --- | --- | --- |
| A | `draft` | Drafting workspace for a private member's bill, not yet before Parliament | `drafting`, `consultation`, `readiness`, `gazettement_requested` |
| B | `gazetted` | The House record, from Gazette notice to assent | `gazetted`, `public_input`, `first_reading`, `committee`, `report_laid`, `second_reading`, `consideration`, `third_reading`, `passed`, `assent` |

Stage keys and labels live in `web/src/lib/domain.ts` (`DRAFT_STAGES`, `HOUSE_STAGES`).

## Who creates bills

- **Verified MPs** start Track A drafts and become lead sponsor (`Sponsorship`, role `lead`). Co-sponsor MPs join when they accept (`Sponsorship.acceptedAt`).
- **CSOs and experts** join a draft only when invited (`BillMember`), and declare an interest on acceptance.
- **Anyone** except neutral officials can file a `BillIdea` that an MP may adopt.
- **The Clerk** brings gazetted bills in directly (all government bills) and records the `GazetteNotice`.
- **A draft moves to Track B** through a `GazettementRequest`: the Speaker approves it, then the Clerk records the Gazette notice. Only that record makes a bill `gazetted`.

## Roles

`User.role` is the global office: `citizen`, `clerk`, `speaker`, `leader`, `moderator`, `admin`.
Being an MP, CSO or expert, or holding an office such as Majority Leader, is a verified `Affiliation`.
The Clerk verifies MPs and offices.

## Visibility

Gazetted bills are always public. Drafts follow `Bill.visibility`: `private` (sponsors), `invited`
(sponsors and accepted members), `public` (everyone). The lead sponsor sets it. See `canSeeBill`.

## Rules to keep

- Article 106(2): a bill is published in the Gazette at least 14 days before first reading (`GAZETTE_NOTICE_DAYS`), unless certified urgent.
- Article 108: a private member's bill cannot impose a tax or charge public funds. The Speaker records a determination on each request.
- Once gazetted, version 1.0 is the text as gazetted and is kept in `Clause.gazettedText`. Adopted amendments change `Clause.text`, the working draft, and never the gazetted text.

## Phases

1. Foundations: data model and roles (PR #6).
2. Clerk's Office (`/clerk`): bill intake, Gazette notices, stage register, frozen gazetted text (`Clause.gazettedText`), MP and office verification.
3. Moderation Console (`/moderation`, `/transparency`): queue ordered by a priority score (worst category, distinct reporters, waiting time, input window closing within 48 hours, escalation), 15-minute claims, return to author with resubmission (re-screened, back to held, at most three times), bulk decisions, reason templates, escalation that only an admin can decide, duplicate clusters and report-burst flags, author history, a team view with overturn rates, and a public monthly report built from the audit trail that names no one.
4. Drafting Workspace (`/drafts`, `/drafts/[slug]`, `services/drafts.ts`): MPs start drafts (blank, or by importing a file; both go through `importDraftBill`), invite co-sponsor MPs and verified CSO/expert contributors or reviewers (who declare an interest on accepting), set visibility, edit the whole text (add, move, amend, remove clauses; renumbered automatically; clauses with public input are kept as omitted), take contributor suggestions (`DraftSuggestion`) and threaded comments (`DraftComment`), write the memorandum (Article 106(2)(a)), fiscal impact and legal opinion, save labelled versions, and open a public consultation window. During consultation the draft appears in the bill reader and on the home page labelled "Draft, not yet before Parliament"; citizens propose, support and vote as on gazetted bills (`inputOpen` covers both), and the sponsors, not the Merge Panel, answer each proposal and write the "what we heard" report.
5. Gazettement Requests and the Speaker's Desk (`services/gazettement.ts`, `/speaker`, Clerk's Office "Gazettement desk" tab): a readiness checklist (memorandum, fiscal impact, legal opinion under Standing Order 182, no open suggestions, text saved as a version, every co-sponsor signed off the current version, consultation closed and answered) and an automatic Article 108 screen. The lead sponsor's request freezes the text. The Clerk checks the pack for completeness (or returns it), the Committee on Private Members' Bills advice is recorded, and the Speaker approves, returns or declines, confirming Article 108. The Clerk then records the Gazette notice, which freezes the text as v1.0, makes the bill public and starts the 14-day notice before first reading (Article 106(2)(b)). The Speaker's Desk also lists pipelines by stage, bills awaiting first reading, and records urgency certificates and committee referrals.
6. House business and the people around it (`services/house.ts`): the **Committee Amendments Desk** (`/merge`, formerly the Merge Panel), where the chair of the committee a bill is before decides its amendments, or the Clerk records the committee's decision, and every decision records the sitting date (`Decision.decidedAs`, `Decision.sittingDate`); **bill ideas** (`/ideas`, `BillIdea`), which anyone except neutral officials can file and a verified MP adopts as a draft, crediting the author; **minority statements** (`MinorityStatement`) that MPs file on a committee report from `report_laid` onwards, shown in the bill's decision log; **House business** (`/business`) for leaders, the Speaker and the Clerk, with Order Paper candidates (14-day notice, urgency, open amendments), a draft business statement, and the caucus's drafts (private drafts show only existence and stage); and citizen labels that mark every bill as "Gazetted, before Parliament", "Passed by Parliament" or "Draft, not yet before Parliament".
