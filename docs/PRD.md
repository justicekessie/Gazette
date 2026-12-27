# Ghazette — Product Requirements Document

**Product:** Ghazette, a citizen legislative participation and collaborative drafting platform for the Parliament of Ghana
**Document status:** Draft v0.1 for discussion
**Last updated:** December 2026
**Interactive prototype:** [`prototype/index.html`](../prototype/index.html)

> All bill names, people, organisations and numbers used in this document and in the prototype are **fictional sample data**. Legal references should be confirmed by the Office of the Clerk and the Legal Services Directorate before use in any official material.

---

## Table of contents

1. [Summary](#1-summary)
2. [Background and problem](#2-background-and-problem)
3. [Goals, non-goals and success metrics](#3-goals-non-goals-and-success-metrics)
4. [Legal and institutional context](#4-legal-and-institutional-context)
5. [Users and personas](#5-users-and-personas)
6. [Roles and permissions](#6-roles-and-permissions)
7. [Bill lifecycle](#7-bill-lifecycle)
8. [Core concepts](#8-core-concepts)
9. [Functional requirements](#9-functional-requirements)
10. [AI and LLM requirements](#10-ai-and-llm-requirements)
11. [Identity, privacy and security](#11-identity-privacy-and-security)
12. [Design and experience](#12-design-and-experience)
13. [Non-functional requirements](#13-non-functional-requirements)
14. [System architecture](#14-system-architecture)
15. [Data model](#15-data-model)
16. [Integrations](#16-integrations)
17. [Moderation and trust and safety](#17-moderation-and-trust-and-safety)
18. [Release plan](#18-release-plan)
19. [Risks and mitigations](#19-risks-and-mitigations)
20. [Open questions](#20-open-questions)
21. [Glossary](#21-glossary)

---

## 1. Summary

Ghazette lets every verified Ghanaian read bills published in the Gazette and propose changes **clause by clause**. Appointed MPs, civil society organisations (CSOs) and experts turn those proposals into formal **change requests** in a version-controlled drafting environment. A **Merge Panel** in the Office of the Clerk accepts, edits or rejects each change, and gives a public reason every time.

AI groups thousands of submissions into themes, flags contradictions within the bill, against existing Acts and against the 1992 Constitution, and produces plain-language and local-language explainers. **AI never decides.** Every change to the text is made by an accountable person and recorded permanently.

The model follows GitHub's collaboration pattern, adapted to Parliament:

| GitHub | Ghazette |
|---|---|
| Issue (anyone) | **Proposal** from any verified citizen |
| 👍 reaction | **Support**: one verified person, one voice |
| Branch and pull request (collaborators) | **Change request** by an appointed drafter |
| Code review and CI checks | **Peer review** plus **AI checks** |
| Maintainer merge | **Merge Panel** decision, with a public reason |
| Release tag | **Numbered bill version** (v1.0 = as gazetted) |
| Changelog | **Public decision log** |

---

## 2. Background and problem

### 2.1 Context
- Ghana's Constitution requires a bill to be **published in the Gazette before it is introduced** in Parliament, which gives the public a window to engage.
- Parliament's committees already invite **memoranda** from the public and stakeholders, but the process relies on letters, emails, hearings in Accra and PDFs.
- Citizens, CSOs and professional bodies increasingly want to engage, and Parliament wants structured, credible input from outside the House.

### 2.2 Problems today

| # | Problem | Consequence |
|---|---|---|
| P1 | Bills are hard to find and read (PDF gazettes, legal language, English only) | Most citizens never see a bill before it passes |
| P2 | No structured channel for clause-level input | Feedback is vague, duplicated and hard to act on |
| P3 | Volume cannot be processed | Committees cannot read thousands of submissions; the loudest voices win |
| P4 | No feedback loop | Citizens never learn what happened to their input, which erodes trust |
| P5 | Drafting collaboration is ad hoc (Word files, email) | Versions get lost, there is no audit trail, and contradictions are missed |
| P6 | Identity is unverifiable online | Bot campaigns and astroturfing are possible, so input is discounted |

### 2.3 Opportunity
Near-universal Ghana Card (NIA) coverage, high mobile penetration and modern LLMs make it possible to run participation that is **open to everyone and still manageable by a small team in the Clerk's office**.

---

## 3. Goals, non-goals and success metrics

### 3.1 Goals
- **G1 Access:** every gazetted bill is readable, searchable, summarised in plain language and available in major Ghanaian languages.
- **G2 Voice:** any verified citizen can propose a change to any clause, or support an existing proposal, in under 3 minutes.
- **G3 Synthesis:** leadership and committees can see what the public wants on a bill in a one-page brief.
- **G4 Orderly drafting:** appointed contributors collaborate on bill text with version control, review and AI quality checks.
- **G5 Accountability:** every proposal and change request gets a recorded decision with a public reason.
- **G6 Integrity:** one verified person, one voice, with privacy protected and a tamper-evident record.

### 3.2 Non-goals
- **Not an e-voting system.** Ghazette does not pass, reject or vote on laws. Only the House does.
- **Not a replacement for committee hearings.** It feeds them.
- **Not a general social network.** There is no free-form feed, no direct messages and no follower counts.
- **Not an automatic drafting tool.** AI does not write law without human authorship and review.

### 3.3 Success metrics

| Metric | Pilot target (1 bill) | Year-1 target |
|---|---|---|
| Verified participants per bill | 5,000 | 50,000 on high-interest bills |
| Share of participants outside Greater Accra | ≥ 50% | ≥ 65% |
| Proposals with a recorded response before Consideration Stage | ≥ 90% | ≥ 95% |
| Median time from proposal to response | ≤ 14 days | ≤ 10 days |
| Committee members who used the AI brief | ≥ 70% | ≥ 80% |
| Change requests citing at least one citizen proposal | ≥ 50% | ≥ 60% |
| Participant trust ("I understand what happened to my input") | ≥ 60% agree | ≥ 75% agree |
| Contradictions caught before Consideration Stage | baseline | +50% vs baseline |
| Accessibility | WCAG 2.2 AA | WCAG 2.2 AA plus USSD coverage |

---

## 4. Legal and institutional context

> **To verify:** exact article and Standing Order references must be confirmed by Parliament's Legal Services Directorate.

- **1992 Constitution, Article 106.** A bill must be published in the Gazette before introduction, with a minimum period (commonly cited as 14 days) unless the bill is certified urgent. Ghazette's public-input window is anchored to this period.
- **Standing Orders of Parliament.** These govern first reading, referral to committee, the committee report, the Consideration Stage (amendments) and third reading. Ghazette's stages mirror them.
- **Legislative authority stays with the House.** A "merge" in Ghazette produces the **committee's recommended text and list of proposed amendments**. Only amendments moved and adopted at the Consideration Stage change the bill.
- **Data Protection Act, 2012 (Act 843).** Governs processing of citizens' personal data. Requires registration with the Data Protection Commission.
- **Right to Information Act, 2019 (Act 989).** Ghazette's public decision log and version history support RTI principles.
- **National Identity Register Act, 2008 (Act 750)** and its regulations govern NIA verification services.
- **Cybersecurity Act, 2020 (Act 1038).** Ghazette is likely to be designated critical information infrastructure.

**Urgent bills.** When a bill is certified urgent and the gazette period is shortened, Ghazette still publishes it immediately, shows an "Urgent — shortened window" banner and records that input time was limited.

---

## 5. Users and personas

| Persona | Description | Needs | Main surfaces |
|---|---|---|---|
| **Ama, trader in Kumasi** | Smartphone, prefers Twi, limited data | Understand what a bill means for her and have a say quickly | Home, bill reader (plain language, Twi), propose, USSD |
| **Kwesi, student journalist** | Power reader, shares on social media | Search clauses, cite versions, track changes | Search, versions, decision log, follow |
| **Fatima, CSO policy lead** | Represents a coalition | Submit formal memoranda; be appointed as a drafter | Organisation profile, memoranda, Drafting Room |
| **Hon. Kofi Asante, MP** | Committee member | See what constituents say; draft amendments | Constituency view, Drafting Room |
| **Efua, legislative drafter** | Technical expert appointed per bill | Precise editing, cross-references, style checks | Drafting Room, AI checks |
| **Selorm, Clerk's officer** | Merge Panel member | Clear queue, defensible decisions, workload control | Merge Panel |
| **Speaker and leadership** | Strategic overview | One-page understanding of public sentiment; appoint contributors | Leadership dashboard, appointments |
| **Observer or auditor** | Media, academia, development partners | Verify integrity and fairness | Public logs, open data export |

---

## 6. Roles and permissions

Roles are **scoped**: drafting rights apply to a specific bill and expire automatically when the bill leaves the relevant stage.

| Capability | Guest | Citizen | Organisation | Drafter | Committee member | Merge Panel | Leadership | Admin |
|---|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|
| Read bills, summaries, decision log | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| Follow bills and get notifications | – | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | – |
| Submit clause proposals | – | ✅ | ✅ | ✅ | ✅ | – ¹ | – ¹ | – |
| Support proposals | – | ✅ | – ² | ✅ | ✅ | – | – | – |
| Submit formal memorandum (attachments) | – | – | ✅ | ✅ | ✅ | – | – | – |
| Open change requests (branches) | – | – | – | ✅ (assigned bills) | ✅ (committee bills) | ✅ | – | – |
| Review and comment on change requests | – | – | – | ✅ | ✅ | ✅ | ✅ (read) | – |
| Merge, edit or reject change requests | – | – | – | – | – | ✅ | – | – |
| Respond to and close citizen proposals | – | – | – | – | – | ✅ | – | – |
| Appoint drafters to a bill | – | – | – | – | – | – | ✅ | – |
| View leadership dashboard and briefs | – | – | – | – | ✅ (own committee) | ✅ | ✅ | – |
| Publish bill and open or close input window | – | – | – | – | – | ✅ | – | – |
| Manage users and moderation | – | – | – | – | – | – | – | ✅ |

¹ Merge Panel and leadership must stay neutral, so they cannot submit proposals in an official capacity.
² Organisations do not add to support counts, which avoids double-counting with their members.

**Separation of duties**
- The author of a change request cannot merge it.
- Merges of high-impact clauses (offences, appropriations, constitutional matters) need **two** Merge Panel approvals.
- Every privileged action is written to an append-only audit log.

---

## 7. Bill lifecycle

```
Gazetted ──► Public input ──► Committee ──► Drafting ──► Merge review ──► Consideration ──► Passed ──► Assent / Act
   │            │ (≥14 days)     │ AI brief     │ CRs open     │ decisions       │ House votes     │
   v1.0         proposals,       themes,        appointed      public reasons,   on recommended  final text,
   published    support          memoranda      drafters       new versions      amendments      full history
```

| Stage | Entry trigger | Who acts | Platform behaviour | Exit |
|---|---|---|---|---|
| **Gazetted** | Clerk publishes the gazetted text | Clerk | v1.0 frozen; bill visible; countdown shown | Input window opens (usually immediately) |
| **Public input** | Window opens | Citizens, organisations | Proposals, support, memoranda; AI clustering runs continuously | Window closes on schedule |
| **Committee** | Bill referred to committee | Committee, Clerk | AI brief produced; leadership appoints drafters | Drafting opened |
| **Drafting** | Drafters appointed | Drafters | Branches and change requests; AI checks required before a CR can be opened | Drafting deadline |
| **Merge review** | CRs open | Merge Panel | Decisions with reasons; versions increment; proposals updated | Committee report adopted |
| **Consideration** | Report laid | House | Platform shows the recommended text and amendments, read-only | Third reading |
| **Passed** | Bill passed | Clerk | Final text published; diff from v1.0 | Assent |
| **Assent / Act** | Presidential assent | Clerk | Marked as Act; linked to the statute library | — |

Each stage has an owner, a deadline, a visible status and automatic notifications to followers.

---

## 8. Core concepts

### 8.1 Structured bill document
Bills are stored as a tree: **Bill → Part → Section (clause) → Subsection → Paragraph**, plus Schedules. Each node has:
- a stable ID (for example `pda/s6/ss2`) that does not change when numbering changes
- display numbering, recomputed after inserts and deletes
- text, a heading and cross-references (resolved links to other nodes)

Import and export use **Akoma Ntoso** (OASIS LegalDocML) XML. PDF output follows the Gazette layout.

### 8.2 Proposal (public lane)
A structured suggestion on one clause:
- `type`: **Keep / Amend / Delete / Insert**
- `proposed_text`: required for Amend and Insert
- `reason`: required, 10–1,500 characters
- attachments: organisations only
- `status`: Under review → Linked → Adopted / Partly adopted / Not adopted / Withdrawn
- `support_count`: unique verified supporters

### 8.3 Change request (drafting lane)
A versioned edit to one or more clauses, raised from a branch of the current bill version:
- title, rationale, author, co-authors
- diff (old → new) for each affected node
- linked proposals (many-to-many)
- AI check results (must be run on the latest revision before submission)
- review comments and approvals
- status: Draft → Open → Changes requested → Merged / Merged with edits / Not adopted

### 8.4 Version
Each merge creates an immutable version (`v1.0` as gazetted, then `v1.1`, `v1.2` …). The version record stores a content hash and the hash of the previous version (a hash chain), making the history tamper-evident.

### 8.5 Decision
A public record linking a proposal or change request to an outcome, a reason, the decider (office, plus an internally logged individual), a timestamp and the resulting version.

---

## 9. Functional requirements

Priority: **P0** = MVP, **P1** = next release, **P2** = later.

### 9.1 Discovery and home (`HOME`)
| ID | Requirement | Priority |
|---|---|---|
| HOME-1 | Clean white home page with a central search bar and short tagline | P0 |
| HOME-2 | Cards for recently gazetted bills showing stage, days left in the input window, participants, clause count and version | P0 |
| HOME-3 | Filter chips: All, Open for input, In committee, On the floor, Passed | P0 |
| HOME-4 | Search across bill titles, summaries and **clause text**, with highlighted snippets that open the matching clause | P0 |
| HOME-5 | Keyboard shortcut `/` focuses search | P1 |
| HOME-6 | Topic browsing (Health, Education, Environment, …) and "bills affecting my region" | P1 |
| HOME-7 | Semantic search ("rules on beach sand") powered by embeddings | P2 |

### 9.2 Bill reader (`READ`)
| ID | Requirement | Priority |
|---|---|---|
| READ-1 | Three-pane desktop layout: clause outline · bill text · contribution panel | P0 |
| READ-2 | Header shows title, sponsor, committee, gazette date, first-reading date, version, lifecycle stepper and input-window countdown | P0 |
| READ-3 | Clicking a clause selects it and shows its proposals, AI summary and "Propose a change" in the side panel | P0 |
| READ-4 | Proposal count badges on clauses and in the outline | P0 |
| READ-5 | "Plain-language summary" toggle shows an AI explainer under each clause, labelled as AI | P0 |
| READ-6 | Language selector (English, Twi, Ewe, Ga, Dagbani, Hausa, Fante, Nzema, …); English remains the official text | P1 |
| READ-7 | Tabs: Bill text · Decision log · Versions (with word-level diffs) | P0 |
| READ-8 | Follow bill (in-app, SMS, email, WhatsApp) | P0 |
| READ-9 | Download as PDF or Akoma Ntoso XML; deep links to any clause and version | P1 |
| READ-10 | Text-to-speech for each clause and summary | P1 |
| READ-12 | Compact / Comfortable density switch, remembered per device | P0 |
| READ-13 | Mobile bill reader (≤ 860 px): full-width text, sticky action bar, clause list and proposals as bottom sheets | P0 |
| READ-11 | "Amended" marker on clauses changed since v1.0 | P0 |

### 9.3 Public proposals (`PROP`)
| ID | Requirement | Priority |
|---|---|---|
| PROP-1 | Verified users can open the proposal form from any clause while the input window is open | P0 |
| PROP-2 | Form: type (Keep/Amend/Delete/Insert), suggested wording (pre-filled with the current clause for Amend), reason | P0 |
| PROP-3 | Live diff preview of the suggested wording against the current text | P0 |
| PROP-4 | **Duplicate detection**: as the user types, show similar existing proposals and offer "Support it instead" | P0 |
| PROP-5 | Support toggle: one per verified person per proposal | P0 |
| PROP-6 | Sort by Most supported or Newest; filter by type and status | P0 |
| PROP-7 | Public display identity chosen by the user (region-only by default) | P0 |
| PROP-8 | Status updates and Merge Panel responses are shown on the proposal and sent to its supporters | P0 |
| PROP-9 | Voice-note proposals, transcribed by AI with user confirmation | P1 |
| PROP-10 | Organisation memoranda: PDF or Word upload, mapped to clauses (with AI help) | P1 |
| PROP-11 | Rate limits: at most 20 proposals per user per bill per day | P0 |
| PROP-12 | Users can edit a proposal within 15 minutes and withdraw it at any time before a decision | P1 |

### 9.4 Drafting Room (`DRAFT`)
| ID | Requirement | Priority |
|---|---|---|
| DRAFT-1 | Available only to drafters appointed to the bill and to committee members | P0 |
| DRAFT-2 | Clause list with proposal counts and "edited" markers; editor for the selected clause | P0 |
| DRAFT-3 | Automatic branch naming (`change/<bill>-clause-<n>-<slug>`) based on the current version | P0 |
| DRAFT-4 | Live word-level diff against the base version | P0 |
| DRAFT-5 | Side panel of citizen proposals on the clause, sorted by support, with **Use wording** and **Link** actions | P0 |
| DRAFT-6 | **Run AI checks** must be completed on the latest text before a change request can be opened | P0 |
| DRAFT-7 | Rationale is required; linked proposals are listed with their support totals | P0 |
| DRAFT-8 | Multi-clause change requests (for example renumbering or a new Part) | P1 |
| DRAFT-9 | Real-time co-editing with presence and comment threads on a CR | P1 |
| DRAFT-10 | Conflict detection when two open CRs touch the same clause; rebase onto the latest version | P1 |
| DRAFT-11 | Peer review: request reviewers, approve, or request changes | P1 |
| DRAFT-12 | Drafting style assistant (Ghanaian drafting conventions, defined terms, numbering) | P1 |
| DRAFT-13 | Mobile Drafting Room (≤ 860 px): full-width editor, inline AI results, clause list and citizen proposals as bottom sheets, sticky Submit | P1 |

### 9.5 Merge Panel (`MERGE`)
| ID | Requirement | Priority |
|---|---|---|
| MERGE-1 | Review queue with Open and Decided tabs; each item shows the AI check status, bill, clause, author and linked support | P0 |
| MERGE-2 | Detail view: diff, rationale, AI flags, linked proposals and other proposals on the same clause | P0 |
| MERGE-3 | Three decisions: **Accept and merge**, **Accept with edits** (final wording is editable), **Not adopted** | P0 |
| MERGE-4 | A public reason is required for every decision | P0 |
| MERGE-5 | Merging creates a new version, updates the clause, updates linked proposals (Adopted / Partly adopted) and notifies their supporters | P0 |
| MERGE-6 | Rejection keeps the text and marks linked proposals Not adopted with the reason | P0 |
| MERGE-7 | Two-person approval for flagged high-impact clauses | P1 |
| MERGE-8 | Bulk responses to clusters of citizen proposals (for example, "Not adopted — outside scope") | P1 |
| MERGE-9 | Queue filters (bill, clause, AI flag, support, age) and service-level timers | P1 |
| MERGE-10 | Export of the committee's recommended text and amendment list for the Order Paper | P1 |
| MERGE-11 | Mobile Merge Panel (≤ 860 px): queue → detail flow, inline AI checks, evidence sheet, stacked decision options, sticky Back / Evidence / Decide bar | P1 |

### 9.6 Leadership dashboard (`DASH`)
| ID | Requirement | Priority |
|---|---|---|
| DASH-1 | KPIs: verified participants, proposals, % answered, open and merged CRs | P0 |
| DASH-2 | Legislative pipeline: bills by stage | P0 |
| DASH-3 | "What citizens are saying": AI-clustered themes per bill with supporter counts | P0 |
| DASH-4 | Participation by region (16 regions) and by constituency | P0 |
| DASH-5 | AI weekly brief per bill, with each claim linked to source proposals, plus PDF export | P1 |
| DASH-6 | Appointment management: appoint or revoke drafters per bill with an expiry date | P0 |
| DASH-7 | Constituency view for MPs (what my constituents said) | P1 |
| DASH-8 | Demographic balance indicators (age band, gender, urban/rural), aggregated with k-anonymity ≥ 50 | P2 |
| DASH-9 | Mobile dashboard (≤ 860 px): 2×2 KPI grid, sticky section chips, swipeable pipeline, stacked bar labels, top-6 regions with expand | P1 |

### 9.7 Notifications (`NOTIF`)
| ID | Requirement | Priority |
|---|---|---|
| NOTIF-1 | In-app notification centre | P0 |
| NOTIF-2 | SMS for key events (window opening and closing, decision on my proposal) | P0 |
| NOTIF-3 | Email digest (daily or weekly) | P1 |
| NOTIF-4 | WhatsApp Business channel | P2 |

### 9.8 Low-bandwidth and offline channels (`CHAN`)
| ID | Requirement | Priority |
|---|---|---|
| CHAN-1 | USSD menu: list open bills → hear or read a summary → support a top proposal | P1 |
| CHAN-2 | SMS shortcode for proposals ("PDA 6 your text") | P2 |
| CHAN-3 | Interactive voice response (IVR) in local languages | P2 |
| CHAN-4 | Installable web app with offline reading of followed bills | P1 |

### 9.9 Public transparency (`OPEN`)
| ID | Requirement | Priority |
|---|---|---|
| OPEN-1 | Public decision log per bill | P0 |
| OPEN-2 | Public version history with diffs | P0 |
| OPEN-3 | Open data API and bulk download (proposals anonymised, decisions, versions) | P1 |
| OPEN-4 | Integrity page showing version hashes, verifiable externally | P1 |

---

## 10. AI and LLM requirements

### 10.1 Principles
1. **AI assists; people decide.** No AI output changes the bill, closes a proposal or removes content on its own.
2. **Always labelled.** Every AI-generated element carries a visible "AI" mark.
3. **Grounded and cited.** Every claim links to its sources (proposals, clauses, Acts, Articles).
4. **Explainable flags.** Each contradiction flag quotes both conflicting provisions.
5. **Evaluated.** Every AI feature has an evaluation set and a published accuracy threshold before launch.
6. **Sovereign data.** Citizen data is processed under contract with no training on submissions; local or in-country hosting where feasible.

### 10.2 Features

| ID | Feature | Input | Output | Human checkpoint | Priority |
|---|---|---|---|---|---|
| AI-1 | **Plain-language summary** of each clause | Clause text and bill context | 1–2 sentences, reading age ~12 | Clerk's office spot-checks before the bill opens | P0 |
| AI-2 | **Duplicate detection** for proposals | Draft proposal and existing proposals (embeddings) | Top similar proposals with scores | User chooses whether to submit or support | P0 |
| AI-3 | **Theme clustering** | All proposals on a bill | Named themes with counts and representative quotes | Committee clerk renames and merges themes | P0 |
| AI-4 | **Clause-level summary of public input** | Proposals on a clause | Short summary with counts | Shown as AI with links to proposals | P0 |
| AI-5 | **Contradiction and consistency checks** | CR text, full bill, statute library, Constitution (RAG) | Flags: *conflict*, *warning*, *ok*, each with citations | Required before CR submission; reviewed by the Merge Panel | P0 |
| AI-6 | **Cross-reference validation** | Bill structure | Broken or changed references after edits | Deterministic check with AI explanation | P0 |
| AI-7 | **Drafting style assistant** | CR text | Style issues (shall vs will, defined terms, numbering) | Drafter accepts or ignores | P1 |
| AI-8 | **Translation** into Ghanaian languages | Summaries and clause text | Translations marked as previews | Certified translators approve before publishing | P1 |
| AI-9 | **Leadership weekly brief** | Themes, CR activity, KPIs | One-page brief with citations | Clerk's office reviews before sending | P1 |
| AI-10 | **Voice-note transcription** | Audio (local languages) | Text proposal | User confirms the transcript | P1 |
| AI-11 | **Moderation triage** | Proposal text | Spam, abuse and off-topic scores | Human moderator decides | P0 |
| AI-12 | **Coordinated campaign detection** | Submission patterns | Alerts on unusual bursts or templated text | Integrity team reviews; never auto-deletes | P1 |
| AI-13 | **Memorandum-to-clause mapping** | Uploaded PDF memoranda | Suggested clause mappings and extracted proposals | Organisation confirms | P1 |

### 10.3 Contradiction check: detail
- **Scope 1, internal:** the CR text against every other clause in the current bill version, including definitions, deadlines, penalties and cross-references.
- **Scope 2, statutory:** against a searchable library of Acts of Parliament and Legislative Instruments, prioritising Acts cited in the bill and Acts with similar subject tags.
- **Scope 3, constitutional:** against the 1992 Constitution, especially the fundamental rights chapters and Article 106 procedure.
- **Output schema:** `{level, title, explanation, sources:[{doc, provision, quote}], confidence}`.
- **Evaluation:** a gold set of at least 200 known contradictions or inconsistencies, curated with the Legal Services Directorate. Launch threshold: recall ≥ 0.8 for *conflict*-level flags at precision ≥ 0.6. The tool favours recall because humans review every flag.

### 10.4 Model and infrastructure
- Model-agnostic interface. The default is a frontier LLM accessed through an API under a data processing agreement, with an option to run an open-weight model in-country for sensitive workloads.
- Retrieval (RAG) store: the statute library chunked by provision with metadata (Act, section, date, amendment status).
- Embeddings for search, duplicate detection and clustering.
- Every prompt, model version and output is logged against the item it relates to, for audit.

---

## 11. Identity, privacy and security

### 11.1 Ghana Card (NIA) verification
1. The user enters their Ghana Card PIN (`GHA-XXXXXXXXX-X`) and mobile number.
2. A one-time code is sent to the phone.
3. A selfie liveness check is matched against the NIA record through an approved verification service.
4. On success, Ghazette stores a **salted hash of the Ghana Card PIN** (for uniqueness), the verification date, region and optional age band and gender (for aggregate statistics). It stores **no card images and no NIA biometrics**.
5. Re-verification is required every 24 months, or on suspicious activity.

**Organisations** are verified separately: Registrar-General's registration or other proof, plus a verified individual acting as the organisation's administrator.

**Diaspora citizens** verify with a Ghana Card where they hold one. Whether they participate is a policy question (see [Open questions](#20-open-questions)).

### 11.2 Public identity options
- **Default:** "Verified citizen · {Region}"
- **Optional:** first name and initial, or full name
- Merge Panel staff see the same public identity. The link to the real identity is restricted to the integrity team under a logged, warrant-style process.

### 11.3 Privacy
- Registration with the **Data Protection Commission** under Act 843; a data protection impact assessment (DPIA) before launch.
- Data minimisation, purpose limitation and published retention schedules. Identity hashes are kept while the account is active, plus 2 years.
- Users can download their data and delete their account. Their proposals remain, de-identified, as part of the legislative record.
- All personal data hosted in Ghana (NITA or a certified in-country cloud).

### 11.4 Security
- OWASP ASVS Level 2 as a minimum, and Level 3 for administrative and Merge Panel functions.
- Hardware-key or app-based 2FA required for drafters, the Merge Panel, leadership and admins.
- Encryption in transit (TLS 1.3) and at rest (AES-256); keys held in a key management service or HSM.
- Append-only audit log of privileged actions; version hash chain anchored daily to an external timestamp.
- Annual penetration test, a bug bounty or vulnerability disclosure programme, and alignment with the Cybersecurity Act, 2020 (Act 1038) requirements for critical information infrastructure.
- DDoS protection and rate limiting, with surge capacity for high-interest bills.

---

## 12. Design and experience

The interactive prototype in [`prototype/index.html`](../prototype/index.html) is the reference for this section.

### 12.1 Design principles
1. **Calm and white.** Plenty of space, one accent colour and no clutter. It should feel like a public reading room, not a social network.
2. **The law reads like law.** Bill text uses a serif typeface at a generous size; the interface uses a clean sans-serif.
3. **Clause first.** Every interaction is anchored to a specific clause.
4. **Show the loop.** Status, responses and versions are always visible, so citizens see what happened.
5. **AI is visible but secondary.** A violet "AI" mark is used consistently, never mixed with official text.
6. **Role-aware, not role-cluttered.** People see only the tools their role allows.
7. **Desktop-rich, mobile-complete.** The full three-pane workspace is for desktop; the same flows fit on a phone, and USSD covers basic phones.

### 12.2 Visual system

| Token | Value | Use |
|---|---|---|
| `--brand` | `#0A6B47` deep green | Primary actions, active states, "open" |
| `--gold` | `#9A6B00` / soft `#FBF3DC` | Similar-proposal hints, under-review status |
| `--red` | `#B42318` | Delete, conflicts, not adopted |
| `--blue` | `#1F5FBF` | Amend, amended clauses |
| `--violet` | `#5B3FB8` | AI features only |
| Ink and greys | `#0F1A14` → `#8A948F` | Text hierarchy |
| Sans | Inter | Interface |
| Serif | Source Serif 4 | Bill text, titles |
| Radius | 8–16 px | Cards, inputs, modals |

**Density: information-rich but calm.** Officials and power readers should see a lot of the bill at once without the page feeling cramped. Text is compact, and white space is kept between sections rather than inside components.

| Element | Size / line height |
|---|---|
| Interface base | 13 px / 1.45 (no text below 10.5 px) |
| Bill text (serif) | 15 px / 1.58, reading measure up to 780 px (~100 characters) |
| Clause heading | 14.5 px serif bold |
| Proposal and AI text | 12.5–13.5 px |
| Page titles | 19–24 px (bill), 40 px (home hero) |
| Top bar | 52 px; bill header ~160 px |
| Desktop panes | outline 236 px · text flexible · contribution panel 384 px |
| Controls | 34 px buttons (28 px small), 20 px pills |

At 1440 × 900, the bill reader shows about 7 clauses at once (about 3 at the earlier, looser scale), and the home grid shows 4 bill cards per row.

**Density switch (user preference).** A two-option control in the top bar (icon buttons with tooltips, exposed to screen readers as a radio group) lets each person choose:

| Mode | For | Bill text | Interface | Reader panes |
|---|---|---|---|---|
| **Compact** (default) | Officials, drafters, power readers | 15 px / 1.58 | 13 px | 236 · flexible · 384 px |
| **Comfortable** | First-time readers, low vision, presenting on a projector | 17 px / 1.7 | 14 px | 270 · flexible · 420 px |

The preference is saved per device, and in a later release to the user's account. Switching re-renders the current screen in place, with no reload. Both modes meet WCAG 2.2 AA, and browser zoom keeps working on top of either.

A subtle red, gold and green stripe in the logo mark is the only national-colour reference. The platform does not use official parliamentary insignia unless Parliament authorises it.

### 12.3 Key screens (desktop, 1440 × 900 reference)

1. **Home**
   - Centred headline ("Every bill. Your voice."), a 680 px search bar with instant clause-level results, and filter chips.
   - A participation strip, then a three-column grid of bill cards with countdown progress bars.
   - A four-step "how it works" band.
2. **Bill reader**
   - Header: title, metadata, 8-step lifecycle stepper, countdown card, follow and export buttons, and tabs (Bill text, Decision log, Versions).
   - Body has three panes:
     - outline (270 px)
     - bill text in serif (max 720 px)
     - contribution panel (420 px), containing the AI summary of public input, sortable proposals with Support buttons, and a primary "Propose a change" button
3. **Propose modal:** Keep/Amend/Delete/Insert control, pre-filled wording with a live diff, reason, an AI "similar proposal found" card with "Support it instead", and a privacy note.
4. **Ghana Card sign-up:** a 3-step modal (card number and phone → liveness animation → choose public display name).
5. **Drafting Room:** bill selector and clause list on the left; branch chip, serif editor, live diff, rationale and linked proposals in the centre; AI checks and citizen proposals (Use wording, Link) on the right.
6. **Merge Panel:** review queue with AI-status icons and support totals on the left; diff, rationale and three decision cards with a required public reason in the centre; AI checks and the proposals addressed on the right.
7. **Leadership dashboard:** KPI tiles, pipeline by stage, AI themes per bill with an animated bar chart, a cited weekly brief, and participation by region.
8. **How it works:** lifecycle flow, the two lanes and the roles.

### 12.3a Mobile bill reader (≤ 860 px)

Most citizens will read bills on a phone, so the bill reader has its own mobile layout rather than a squeezed desktop one.

| Element | Mobile behaviour |
|---|---|
| Top bar | Logo mark, density switch, role menu, notifications and a short **Sign in** button. The wordmark is hidden below 400 px. Stays sticky. |
| Bill header | Title (21 px), wrapped metadata, a one-line stage summary ("Stage 2 of 8 · Public input · 11 days left") above a labelless progress bar, and a compact countdown card with Follow and download buttons |
| Tabs | Horizontally scrollable |
| Reading toolbar | Plain-language toggle and language picker stay sticky under the top bar |
| Bill text | Full width with a 16 px gutter, 16 px serif (17.5 px in Comfortable), proposal counts shown above each clause heading |
| **Action bar** (sticky bottom, 64 px plus the safe area) | ☰ clause list · selected clause card ("Clause 6 · 2 proposals / Fees"), which opens its proposals · **Propose** (primary) |
| **Clause list** | Bottom sheet (up to 86% of the screen height) with a sticky header and 44 px rows; tapping a clause closes the sheet and scrolls to that clause |
| **Proposals panel** | Opens as a bottom sheet when a clause or the action-bar card is tapped; contains everything in the desktop side panel |
| Sheets | Drag handle, close button, backdrop tap, swipe down (> 90 px) or `Esc` to close; page scroll is locked while a sheet is open |
| Modals (propose, sign-up) | Become bottom sheets with full-width 44 px buttons |
| Toasts | Sit above the action bar, at most 2 at a time |

Touch targets are at least 44 px. There is no horizontal scrolling at 360–430 px widths. The layout respects `env(safe-area-inset-bottom)` for phones with a home indicator.

### 12.3b Mobile Drafting Room and Merge Panel (≤ 860 px)

Drafters and Clerk's officers mostly work at a desk, but they need to review and act from committee rooms and while travelling. Both workspaces reuse the bill reader's mobile patterns: a sticky action bar, bottom sheets and a 16 px gutter.

**Drafting Room**

| Element | Mobile behaviour |
|---|---|
| Header | Title, role pill and a wrapping branch line (the branch name is truncated with an ellipsis) |
| Editor | Full width, 16 px serif, live word-level diff below it |
| AI checks | Results appear **inline** under the diff (they live in the side panel on desktop); *Run AI checks* scrolls to them |
| Clause list sheet | Bill selector, clauses (44 px rows) and change requests on this bill; picking a clause loads it and closes the sheet |
| Citizen proposals sheet | Same as the desktop right panel. *Link* keeps the sheet open; *Use wording* closes it so the drafter sees the edited text |
| Action bar | ☰ clause list · clause card ("Clause 7 · 1 proposal · 1 linked") that opens the proposals sheet · **Submit** (runs the same checks as *Open change request*) |

**Merge Panel**

| Element | Mobile behaviour |
|---|---|
| Queue | Full-width list (the default view), with Open / Decided tabs and cards showing the AI status, clause, author and supporters |
| Review | Tapping a request opens a detail view with a "‹ Review queue" link, diff, rationale, **inline AI checks** and a button for the evidence sheet |
| Evidence sheet | Linked proposals with status and support, plus other proposals on the clause |
| Decision | Options stack vertically as full-width 52 px rows; the reason field and a full-width **Record decision** button follow |
| Action bar | ‹ back to queue · card (AI status · linked proposals · supporters) that opens the evidence sheet · **Decide** (scrolls to the decision options; hidden once decided) |
| After deciding | Stays on the request with the recorded outcome at the top; Back returns to the queue |

### 12.3c Mobile Leadership dashboard (≤ 860 px)

The Speaker and leadership often check participation between sittings, on a phone. The mobile dashboard puts the headline numbers first and keeps everything else one tap away.

| Element | Mobile behaviour |
|---|---|
| Header | Eyebrow and title on full width; session pill and **Export briefing** on the line below |
| Section chips | Sticky under the top bar: *Overview · Pipeline · Citizens say · Regions*. Tapping scrolls to the section, and the active chip updates as you scroll |
| KPIs | 2 × 2 grid of compact tiles (value 21 px) |
| Pipeline | One horizontal, snap-scrolling row of stage cards (128 px each) with a "Swipe ›" hint; empty stages are dimmed |
| What citizens are saying | Title, subtitle and a full-width bill picker stacked; each theme shows its label and count on one line with a full-width bar below |
| AI weekly briefing | Full width under the themes |
| Participation by region | Sorted by participation; the top 6 regions are shown, with a **Show all 16 regions** toggle |
| Prototype disclaimer | Becomes a static line at the bottom of the page instead of a floating label |

There is no horizontal page scrolling at 360–430 px. The only sideways scroll is the pipeline row, which is clearly marked.

### 12.4 Interaction details
- Keyboard: `/` focuses search, `Esc` closes modals and `Enter` selects a clause. The focus ring is always visible.
- Toast confirmations for every state change ("Support recorded — one verified person, one voice").
- Guests who try to propose, support or follow are sent straight into verification, then returned to the action.
- Empty states explain what to do next. Errors explain how to fix the problem.
- Motion: 150–250 ms ease-out, and disabled under `prefers-reduced-motion`.

### 12.5 Accessibility
- WCAG 2.2 AA: contrast ≥ 4.5:1, focus visible, targets ≥ 24 px, semantic landmarks, ARIA for tabs, dialogs and toggles.
- Screen-reader announcements for toasts and live diffs.
- Text-to-speech for clauses and summaries; adjustable text size; reading-level target of age ~12 for summaries.

### 12.6 Copy and tone
Plain, respectful and non-partisan, with no exclamation marks or gamification. Decisions are phrased neutrally ("Not adopted" rather than "Rejected").

---

## 13. Non-functional requirements

| Area | Requirement |
|---|---|
| Performance | Home page LCP < 2.0 s on a 3G Fast profile; bill reader interactive < 3 s; search results < 300 ms at p95 |
| Scale | 1 million registered users; 50,000 concurrent readers on a high-interest bill; 10,000 proposals per hour peak |
| Availability | 99.9% monthly; 99.95% during open input windows; RPO ≤ 15 min, RTO ≤ 1 h |
| Data residency | All personal data stored and processed in Ghana |
| Localisation | Interface in English plus at least 6 Ghanaian languages by Year 1; dates in DD Month YYYY |
| Browser support | Last 2 versions of Chrome, Edge, Firefox and Safari; Android Go devices |
| Auditability | Every state change is reconstructible from the event log |
| Open standards | Akoma Ntoso, OpenAPI 3.1, OAuth 2.1 / OIDC |
| Maintainability | Typed codebase, ≥ 80% coverage on domain logic, infrastructure as code |

---

## 14. System architecture

```
                ┌─────────────────────┐     ┌──────────────┐
 Citizens ─────►│ Web app (Next.js,   │     │ USSD / SMS   │◄── basic phones
 Drafters       │ installable)        │     │ gateway      │
 Clerk ────────►│ SSR + client islands│     └──────┬───────┘
                └─────────┬───────────┘            │
                          ▼                        ▼
                ┌──────────────────────────────────────────┐
                │ API gateway (rate limits, WAF, auth)     │
                └─────────┬────────────────────────────────┘
        ┌─────────────────┼──────────────────────────┬───────────────┐
        ▼                 ▼                          ▼               ▼
 ┌─────────────┐  ┌───────────────┐        ┌────────────────┐ ┌──────────────┐
 │ Identity    │  │ Legislative   │        │ AI service     │ │ Notification │
 │ (OIDC, NIA  │  │ core: bills,  │◄──────►│ RAG, embeddings│ │ (SMS, email, │
 │ adapter,2FA)│  │ versions, CRs,│        │ LLM gateway,   │ │ push, WA)    │
 └─────────────┘  │ proposals,    │        │ eval logging   │ └──────────────┘
                  │ decisions     │        └───────┬────────┘
                  └──────┬────────┘                │
                         ▼                         ▼
            ┌────────────────────────┐   ┌──────────────────────┐
            │ PostgreSQL (+ pgvector)│   │ Statute library      │
            │ event log / audit      │   │ (Akoma Ntoso corpus) │
            └────────────────────────┘   └──────────────────────┘
                         │
                         ▼
            Object storage (memoranda, exports) · Search (OpenSearch) · Queue (jobs)
```

**Suggested stack**
- **Frontend:** Next.js (React, TypeScript), Tailwind CSS with design tokens, Radix UI primitives
- **Backend:** TypeScript (NestJS) or Python (FastAPI); PostgreSQL with pgvector; Redis; a job queue
- **Document versioning:** a structured-document model with clause-level diffs, plus a content-addressed version store using a hash chain. Optionally mirrored to a git repository per bill for external verification.
- **Search:** OpenSearch with Akoma Ntoso-aware indexing
- **AI:** a provider-agnostic LLM gateway; retrieval over the statute library; an evaluation harness in CI
- **Infrastructure:** containers on an in-country cloud or the NITA data centre; infrastructure as code (Terraform); observability with OpenTelemetry

---

## 15. Data model

```
User(id, ghana_card_hash, phone_hash, region, constituency?, age_band?, gender?,
     display_mode, verified_at, status)
Organisation(id, name, reg_number, type, verified_at, admin_user_id)
RoleAssignment(id, user_id, role, scope_type[bill|committee|global], scope_id,
               appointed_by, starts_at, expires_at, revoked_at)

Bill(id, slug, title, long_title, sponsor, committee_id, gazette_ref, gazetted_at,
     first_reading_at, stage, input_opens_at, input_closes_at, urgent:boolean,
     current_version_id)
BillVersion(id, bill_id, number, parent_version_id, content_akn, content_hash,
            prev_hash, created_by_decision_id, created_at)
Node(id, bill_id, stable_key, type[part|section|subsection|paragraph|schedule],
     parent_id, order, display_number, heading)
NodeText(node_id, version_id, text, plain_summary, translations jsonb)

Proposal(id, bill_id, node_stable_key, base_version_id, author_user_id|org_id,
         type[keep|amend|delete|insert], proposed_text, reason, status,
         support_count, cluster_id, created_at, moderation_state)
Support(proposal_id, user_id, created_at)                 -- unique(proposal_id,user_id)
Memorandum(id, org_id, bill_id, file_uri, extracted jsonb, status)

ChangeRequest(id, bill_id, base_version_id, title, rationale, author_user_id,
              status, created_at, ai_check_run_id)
ChangeRequestEdit(cr_id, node_stable_key, old_text, new_text, op[replace|insert|delete])
ChangeRequestProposal(cr_id, proposal_id)
Review(id, cr_id, reviewer_id, verdict[approve|changes|comment], body)
AICheckRun(id, target_type, target_id, model, prompt_hash, results jsonb, created_at)

Decision(id, target_type[proposal|cr], target_id, outcome, public_reason,
         decided_by_office, decided_by_user_id, second_approver_id?, decided_at,
         resulting_version_id?)
Cluster(id, bill_id, label, summary, size, support_total, curated_by?)
Notification(id, user_id, type, payload, channel, sent_at, read_at)
AuditEvent(id, actor_id, action, target, before, after, ip_hash, at)  -- append-only
```

---

## 16. Integrations

| System | Purpose | Notes |
|---|---|---|
| NIA (through an approved verification service) | Identity verification | Contract and data sharing agreement with NIA |
| SMS aggregator / telcos (MTN, Telecel, AT) | OTP, notifications, USSD shortcode | Shortcode licensing by NCA |
| Ghana Publishing Company / Assembly Press | Source of the gazetted text | Ideally an Akoma Ntoso feed |
| Parliament e-Parliament / Hansard systems | Order Paper, committee reports | Export recommended text and amendments |
| Statute library (Acts and LIs) | AI grounding and cross-references | Digitisation effort may be needed |
| Ghana.gov / NITA | Hosting, SSO for officials | Government cloud standards |
| Email / WhatsApp Business | Notifications | Opt-in only |

---

## 17. Moderation and trust and safety

- **Community guidelines:** on-topic, respectful and lawful. No hate speech, incitement, doxxing or personal attacks on MPs or citizens.
- **Pipeline:** AI pre-screen → human moderator queue → decision (publish, hold, or remove with a reason) → user notified → right to appeal (a second moderator reviews within 72 hours).
- **Political neutrality:** moderators follow published rules. Moderation statistics are published per bill. Moderators never edit proposal content.
- **Brigading:** support from accounts verified in the last 24 hours during a burst is held for review. Templated mass submissions are grouped and counted, not deleted.
- **Transparency report:** published quarterly.

---

## 18. Release plan

| Phase | Timeline (indicative) | Scope | Exit criteria |
|---|---|---|---|
| **0. Discovery** | Months 0–2 | Stakeholder workshops (Clerk, committees, CSOs), legal review, NIA and DPC engagement, usability tests of the prototype | Signed memorandum of understanding (MoU); DPIA drafted; pilot bill selected |
| **1. MVP pilot** | Months 3–6 | HOME, READ, PROP (P0), identity, Merge Panel responses to proposals, decision log, AI-1/2/3/4/11 | One bill runs through public input with ≥ 5,000 participants and ≥ 90% responses |
| **2. Drafting** | Months 7–10 | DRAFT, MERGE (P0 and P1), versions, AI-5/6/7, leadership dashboard, appointments | One committee uses the Drafting Room for a full bill |
| **3. Scale and inclusion** | Months 11–15 | Translations (AI-8), USSD, voice notes, organisation memoranda, open data API, briefs | 6 languages; USSD live; 5+ bills per meeting |
| **4. Institutionalise** | Months 16+ | Standing Orders guidance, e-Parliament integration, regional and constituency features | Platform referenced in committee procedures |

---

## 19. Risks and mitigations

| Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|
| Parliament sees the platform as bypassing its authority | Medium | High | Frame merges as committee recommendations; Clerk owns the Merge Panel; co-design with the Clerk's office |
| Low participation outside Accra and among women | High | High | USSD, local languages, radio partnerships, CSO outreach, regional dashboards |
| Overwhelming volume | Medium | High | Duplicate detection, support instead of repeats, clustering, bulk responses |
| Partisan capture or astroturfing | Medium | High | One person, one voice; campaign detection; transparent rules |
| Privacy breach or loss of trust in NIA data | Low | Very high | Store hashes only, in-country hosting, DPIA, audits, minimal data |
| AI errors (missed or false contradictions, bad translations) | Medium | Medium | Humans review every output; evaluation thresholds; AI labelling; certified translators |
| Urgent bills shorten the window | Medium | Medium | Banner and record; still allow input until Consideration |
| Vendor lock-in | Medium | Medium | Open standards (Akoma Ntoso, OpenAPI), open-source core, data export |
| Sustainability and funding | Medium | High | Budget line in Parliament's appropriation; development-partner bridge funding; low-ops architecture |
| Political retaliation against contributors | Low | High | Region-only display by default; strict access controls on identity links |

---

## 20. Open questions

1. Who formally constitutes the **Merge Panel**: the Clerk's office only, or the Clerk with committee leadership?
2. Should **diaspora** Ghana Card holders participate, and should their input be shown separately?
3. Should **private members' bills** and **Legislative Instruments** also be on the platform?
4. How should support counts be presented so that they don't read as a referendum?
5. Is two-person approval needed for all merges, or only high-impact clauses?
6. What is the legal status of a citizen proposal as a submission? Does it count as a "memorandum" to the committee?
7. Which Ghanaian languages come first, and who certifies translations?
8. Should the platform record and link committee hearing videos and Hansard?
9. Which hosting arrangement is used: NITA data centre or an in-country commercial cloud?
10. How long are proposals retained after a bill is passed or withdrawn?
11. **SMS notifications and phone storage.** The app stores phone numbers only as one-way hashes, which cannot be used to send SMS. Should phone numbers be stored encrypted, with explicit consent, so that SMS notifications (NOTIF-2) can be sent?
12. Who appoints moderators, and should moderators be Parliament staff, an independent contractor, or both?

---

## 21. Glossary

| Term | Meaning |
|---|---|
| **Gazette** | The official government publication in which bills are published before introduction |
| **Clause** | A numbered section of a bill (it becomes a "section" once enacted) |
| **Proposal** | A citizen's structured suggestion to keep, amend, delete or insert a clause |
| **Support** | A verified citizen's endorsement of an existing proposal |
| **Change request (CR)** | An appointed drafter's versioned edit to the bill text, with rationale and linked proposals |
| **Merge Panel** | Officers of the Clerk to Parliament who decide on change requests and respond to proposals |
| **Version** | An immutable snapshot of the bill after a merge (v1.0 = as gazetted) |
| **Decision log** | The public record of every decision and its reason |
| **Consideration Stage** | The stage at which the House debates and votes on amendments clause by clause |
| **Akoma Ntoso** | An international XML standard for legislative documents |
| **NIA** | National Identification Authority, the issuer of the Ghana Card |
| **RAG** | Retrieval-augmented generation: grounding AI answers in a searchable document library |
