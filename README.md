# Ghazette

**Read the bills. Shape the law.**

Ghazette is a citizen legislative participation and collaborative drafting platform designed for the Parliament of Ghana. Any verified Ghanaian can read a gazetted bill and propose changes clause by clause. Appointed MPs, civil society organisations (CSOs) and experts turn those proposals into version-controlled change requests. The Office of the Clerk decides each change, and every decision comes with a public reason.

> **Status:** working MVP in `web/` (demo data and a mock identity provider), plus the interactive prototype. All bills, people, organisations and figures shown are **fictional sample data**. This is not an official Parliament of Ghana service.

![Home](docs/screenshots/01-home.png)

---

## Why

The Constitution requires a bill to be published in the Gazette before it is introduced in Parliament. That window exists so the public can engage, but today engagement relies on PDFs, letters and hearings in Accra. Input is hard to give, harder to process, and citizens rarely learn what happened to it.

Ghazette makes that window useful:

| For | Ghazette provides |
|---|---|
| **Citizens** | A clean, searchable reader with plain-language and local-language summaries, and a 3-minute way to propose or support a change |
| **CSOs and experts** | Formal memoranda and, when appointed, a seat in the Drafting Room |
| **MPs and committees** | AI-grouped themes, constituency insight and a version-controlled drafting workspace |
| **The Clerk's office** | An orderly review queue with AI contradiction checks and a decision workflow |
| **The Speaker and leadership** | A one-page view of public sentiment and the legislative pipeline |
| **Everyone** | A permanent public decision log and version history |

## How it works

Ghazette follows GitHub's collaboration pattern, adapted for Parliament:

```
 Anyone (verified)          Appointed contributors          Merge Panel (Clerk)          The House
 ─────────────────          ──────────────────────          ───────────────────          ─────────
 Proposal  ≈ issue    ──►   Change request ≈ pull     ──►   Accept · Edit · Reject  ──►  Consideration
 Support   ≈ 👍             request on a branch, with      with a public reason,        Stage vote on the
                            AI checks ≈ CI                 new numbered version         recommended text
```

1. **Gazetted:** the bill is published as v1.0, and the public-input countdown starts.
2. **Public input:** verified citizens propose *Keep / Amend / Delete / Insert* on any clause, or support existing proposals (one person, one voice).
3. **Committee:** AI groups thousands of proposals into themes and briefs members.
4. **Drafting:** appointed drafters open change requests and link the citizen proposals they address. AI checks for contradictions within the bill, against other Acts and against the 1992 Constitution.
5. **Merge review:** the Merge Panel accepts, edits or rejects each change with a public reason. Linked proposals and their supporters are updated automatically.
6. **Consideration and passage:** the House votes. Legislative authority always stays with Parliament.

AI assists, and people decide. Every AI output is labelled, cited and reviewed by a person.

## The app

The working application is in [`web/`](web/): Next.js, Prisma and TypeScript. It includes Ghana Card sign-in (with a mock NIA provider until a real integration is contracted), the bill reader with proposals and support, the Drafting Room with Claude-powered or rule-based contradiction checks, the Merge Panel with hash-chained versions, and the leadership dashboard with drafter appointments. To run it locally:

```bash
cd web && npm install && cp .env.example .env && npm run setup && npm run dev   # needs PostgreSQL; see web/README.md
```

Before the first run, set `APP_SECRET` in `web/.env` to a long random value. See [`web/README.md`](web/README.md) for the demo accounts, the architecture and what is needed before production.

## Interactive prototype

**▶ Live prototype:** https://claude.ai/artifact/GsUnYYxoZzDfKvsTsK7BcD (private until shared; works on desktop and on phones)

A complete, clickable desktop prototype is in [`prototype/index.html`](prototype/index.html). It is a single file with no build step.

To link to a screen directly, add `#bill-pda`, `#drafting`, `#merge`, `#dashboard` or `#how` to the link (the drafting, merge and dashboard screens need the matching role selected).

```bash
open prototype/index.html        # macOS
xdg-open prototype/index.html    # Linux
```

Or serve the folder:

```bash
npx serve prototype
```

Use the **"Demo — view as"** switcher in the top bar to move between roles:

| Role | What to try |
|---|---|
| **Guest** | Search for "fees", open a bill, toggle *Plain-language summary*, then try to propose. You will be taken through Ghana Card verification. |
| **Citizen — verified** | Propose a change and watch the live diff and the *similar proposal found* hint. Support proposals. |
| **Drafter — appointed** | Open the **Drafting Room**. Use citizen wording, link proposals, **Run AI checks**, then open a change request. |
| **Merge Panel — Clerk** | Review the queue, then **Accept & merge** with a reason. Check the bill's *Versions* and *Decision log* tabs. |
| **Speaker & leadership** | See the **Leadership** dashboard: KPIs, pipeline, AI themes, regional participation and the weekly brief. |

Use the **density switch** next to the role menu to choose **Compact** (default: more on screen) or **Comfortable** (larger text, more space). Your choice is remembered.

Changes persist in your browser's local storage. Choose *↺ Reset demo data* in the role switcher to start over.

| Bill reader | Propose a change |
|---|---|
| ![Bill reader](docs/screenshots/02-bill-reader.png) | ![Propose](docs/screenshots/03-propose.png) |
| **Drafting Room** | **Merge Panel** |
| ![Drafting Room](docs/screenshots/04-drafting-room.png) | ![Merge Panel](docs/screenshots/05-merge-panel.png) |

![Leadership dashboard](docs/screenshots/06-leadership.png)

### On a phone

The bill reader adapts below 860 px. To try it, open the prototype in your browser's device mode, or on a phone. The bill text uses the full width, and a sticky action bar at the bottom gives access to the clause list, the selected clause's proposals and **Propose**. Proposals and the clause list open as bottom sheets you can swipe down to close.

| Reading | Proposals (bottom sheet) | Clause list |
|---|---|---|
| <img src="docs/screenshots/07-mobile-reader.png" width="250" alt="Mobile bill reader"> | <img src="docs/screenshots/08-mobile-proposals.png" width="250" alt="Mobile proposals sheet"> | <img src="docs/screenshots/09-mobile-clauses.png" width="250" alt="Mobile clause list"> |

The **Drafting Room** and **Merge Panel** also work on a phone, so drafters and Clerk's officers can work away from their desks:

- **Drafting Room:** a full-width clause editor with a live diff and inline AI check results. The action bar opens the clause list and the citizen proposals (*Use wording* and *Link* work from the sheet), and **Submit** opens the change request.
- **Merge Panel:** a list-then-detail flow. The review queue is a full-width list; tapping a request opens its review with the diff, rationale and AI checks. The action bar goes back to the queue, opens the evidence sheet (linked proposals and supporters), and **Decide** jumps to the stacked decision options.

| Drafting Room | Review queue | Reviewing a change request |
|---|---|---|
| <img src="docs/screenshots/10-mobile-drafting.png" width="250" alt="Mobile Drafting Room"> | <img src="docs/screenshots/11-mobile-queue.png" width="250" alt="Mobile review queue"> | <img src="docs/screenshots/12-mobile-review.png" width="250" alt="Mobile change request review"> |

The **Leadership dashboard** works on a phone too. It has a 2×2 grid of headline figures, sticky section chips (Overview · Pipeline · Citizens say · Regions) that highlight as you scroll, a pipeline you swipe sideways, theme bars with the label above each bar, and the top 6 regions with a *Show all 16 regions* toggle.

| Overview | What citizens are saying |
|---|---|
| <img src="docs/screenshots/13-mobile-dashboard.png" width="250" alt="Mobile leadership dashboard"> | <img src="docs/screenshots/14-mobile-dashboard-themes.png" width="250" alt="Mobile dashboard themes and AI briefing"> |

## Key features

- **Clause-level everything.** Bills are stored as structured Parts, Sections and Subsections, and are exportable as Akoma Ntoso XML.
- **Ghana Card (NIA) verification.** One verified person, one voice. Only a salted hash is stored, and people appear as "Verified citizen · Region" by default.
- **Structured proposals** (Keep / Amend / Delete / Insert), with live diffs and AI duplicate detection.
- **Drafting Room** with branches, word-level diffs, linked citizen proposals and mandatory AI checks.
- **Merge Panel** with three decision types, a required public reason, automatic versioning and supporter notifications.
- **AI layer:** plain-language summaries, translations into Ghanaian languages, theme clustering, contradiction and cross-reference checks, weekly leadership briefs, and moderation triage.
- **Public accountability:** a decision log, version history with diffs, and a hash-chained integrity record.
- **Inclusion:** low-bandwidth installable web app, USSD and SMS, voice-note proposals, text-to-speech, and WCAG 2.2 AA.

### Desks for the House

| Desk | What it does |
| --- | --- |
| **Clerk: Sittings** (`/clerk/sittings`) | Sitting calendar, Order Paper builder, Votes and Proceedings (outcomes move bills to their next stage), papers laid, authentication and assent. Public pages: `/sittings`, `/sittings/[date]`, and a marshalled list of amendments for each bill. |
| **Committee** (`/merge/committee`) | Committee sittings with attendance and quorum, memoranda and public hearings, declarations of interest, requests for more time. A report builder (`/merge/report/[slug]`) drafts the committee report from the record; the Clerk lays it. |
| **Speaker** (`/speaker`) | Report deadlines and extension requests, admission of notices of motions, questions and statements, and a register of rulings with templates, including an Article 108 opinion (public at `/rulings`). First and Second Deputy Speakers get the same desk. |
| **Business Committee** (`/business`) | One business statement a week, agreed by both Leaders before it is published; flags the backbench week; printable briefing packs for Members; whip notices seen only by the caucus. |
| **Moderation** (`/moderation`, `/moderation/checks`) | Second-opinion sampling of decisions, sensitive mode per bill, takedown requests from authorities, shared reply templates, moderators' languages, and a prompt to take a break. Public, versioned rules at `/rules`. |
| **Administration** (`/admin`) | Alerts; two-person role changes; data protection requests (30-day target); maintenance mode; daily anchors of the audit chain shown on `/record`; operations log. |

### Law library

`/law` holds the laws of Ghana to read and cite, starting with the **Constitution of the Republic of Ghana, 1992** (as amended to 1996) and four Acts. Each text is imported from a named source with a fingerprint of the exact file used, waits for the Office of the Clerk to check it against the official print, and is published with the checker's name and date. Corrections are made openly and shown beside the text. Copies are unofficial: the authoritative text is the official print.

- `web/scripts/law/parse_constitute_pdf.py` turns the Constitute Project PDF into `web/data/law/constitution-1992.json` (needs `pdftotext` from poppler-utils).
- `web/scripts/law/parse_act_pdf.py` does the same for Acts, with each source's settings in `web/scripts/law/acts.json`. The library has the **Data Protection Act, 2012 (Act 843)**, from the Data Protection Commission's published copy, and the **Right to Information Act, 2019 (Act 989)**, from Laws.Africa's CC BY 4.0 edition. The **Office of the Special Prosecutor Act, 2017 (Act 959)** and the **Public Procurement Act, 2003 (Act 663)**, as amended by Act 914, come from scanned copies published by the Office and by the Public Procurement Authority, read by OCR (`web/scripts/law/ocr_pdf.sh`, needs tesseract): list labels are set by their order and case rather than by what OCR read, and every repair is listed. Anything the import could not settle is stored as a review point tied to its section: the review desk lists them grouped and linked, and flags each section in the text. A consolidated reprint's amendment footnotes are kept as notes under the section they belong to; a Schedule printed as a table that OCR cannot read is shown as a pointer to the print, not as garbled text. Re-running a better parse of the same source refreshes a version only while it is unpublished and uncorrected.
- **Amend** on any article or section opens `/law/<law>/amend/<provision>`: replace wording, change words, insert a subsection or repeal, for the whole provision or one part. Ghazette drafts the amending clause in the usual form and shows the provision as amended. MPs add it to a draft bill or start an amending bill; citizens send it to MPs as a bill idea.
- `npm run law:import` loads new data files for review; each Vercel build runs it, and a source already imported is skipped.
- Citations such as "article 108 of the Constitution" in bills link to the article once the Constitution is published, and the legal editor can insert and check them.

Legal text is edited in a clause-aware editor (subsection markers, cross-references, defined terms, structure checks, tracked changes). Reports, rulings and statements use a document editor with templates and print to PDF.

## Documentation

- 📄 **[Product Requirements Document](docs/PRD.md):** goals, personas, roles and permissions, lifecycle, functional requirements, AI requirements, identity and privacy, design system, architecture, data model, release plan, risks and open questions.

## Proposed technology

| Layer | Choice |
|---|---|
| Web | Next.js (React, TypeScript), Tailwind CSS design tokens, Radix UI |
| API | NestJS or FastAPI, OpenAPI 3.1 |
| Data | PostgreSQL with pgvector, Redis, OpenSearch, object storage |
| Documents | Structured clause model, Akoma Ntoso import and export, hash-chained versions |
| AI | Provider-agnostic LLM gateway, retrieval over a Ghana statute library, evaluation harness in CI |
| Identity | OIDC, NIA verification adapter, 2FA for privileged roles |
| Channels | SMS and USSD gateway, email, WhatsApp Business (opt-in) |
| Hosting | In-country (NITA data centre or a certified local cloud), Terraform, OpenTelemetry |

## Roadmap

| Phase | Scope |
|---|---|
| 0. Discovery | Workshops with the Clerk's office, committees and CSOs; legal review; NIA and Data Protection Commission engagement; prototype usability testing |
| 1. MVP pilot | Bill library, search, reader, proposals and support, Ghana Card sign-up, responses and decision log, core AI |
| 2. Drafting | Drafting Room, Merge Panel, versions, contradiction checks, leadership dashboard, appointments |
| 3. Scale and inclusion | Translations, USSD, voice notes, organisation memoranda, open data API |
| 4. Institutionalise | Standing Orders guidance and e-Parliament integration |

## Repository layout

```
.
├── README.md
├── docs/
│   ├── PRD.md              # Product requirements document
│   └── screenshots/        # Prototype screenshots
├── prototype/
│   └── index.html          # Interactive prototype (single file, no build): the design reference
└── web/                    # The application (Next.js + Prisma + TypeScript)
```

## Contributing

This project is at concept stage. Feedback on the PRD and prototype from parliamentary staff, CSOs, legal drafters, designers and engineers is welcome. Please open an issue.

## Disclaimer

Ghazette is an independent concept. It is not affiliated with, endorsed by, or operated by the Parliament of Ghana, the National Identification Authority or any government body. Legal references in the documentation should be verified by qualified counsel.
