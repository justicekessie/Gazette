# Gazette web app

The working application behind the [Gazette PRD](../docs/PRD.md). Citizens verify with a Ghana Card, read gazetted bills clause by clause and propose or support changes. Appointed drafters turn proposals into change requests, checked for contradictions. The Merge Panel decides each change with a public reason, and every merge creates a new hash-chained version of the bill. Leadership gets a dashboard and appoints drafters.

The interactive design reference is [`../prototype/index.html`](../prototype/index.html). The app uses the same design system, including the Compact / Comfortable density switch and the phone layouts.

## Quick start

Requirements: Node.js 20 or later, and PostgreSQL 14 or later.

Create a database and a user for it. With a local PostgreSQL, for example:

```bash
psql -U postgres -c "CREATE ROLE gazette LOGIN PASSWORD 'gazette' CREATEDB" -c "CREATE DATABASE gazette OWNER gazette"
```

Then:

```bash
cd web
```

```bash
npm install
```

```bash
cp .env.example .env
```

In `.env`, set `DATABASE_URL` to your database (the default matches the example above; `DIRECT_URL` can be the same URL or left out), and set `APP_SECRET` to a long random value. You can generate one with this command:

```bash
openssl rand -hex 32
```

Then create the tables, load sample data and start the app:

```bash
npm run setup
```

```bash
npm run dev
```

Open http://localhost:3000. With `DEMO_MODE="true"`, the **Switch demo account** link in the banner lets you try each role:

| Demo account | Role | Try |
|---|---|---|
| Abena Nyarko | Citizen | Propose and support changes on the Public Data Access Bill |
| Hon. Kofi Asante | Drafter (MP), appointed to 3 bills | Drafting Room → use citizen wording → **Run AI checks** → open a change request |
| Ama Owusu | Drafter (CSO) | Same, on the Public Data Access Bill |
| Efua Boateng | Drafter (expert) | Same, on two bills |
| Selorm Agbeko | Merge Panel (Clerk) | Merge Panel → accept, edit or reject with a public reason |
| Yaw Darko | Moderator | Moderation → publish held proposals, remove reported ones with a reason, decide appeals |
| Office of the Speaker | Leadership | Dashboard → appoint or revoke drafters |

To try the real sign-in flow instead, open **Sign in** and enter any well-formed Ghana Card number, such as `GHA-123456789-0`, and any Ghanaian mobile number. In demo mode the one-time code is shown on screen instead of being sent by SMS.

## Scripts

| Command | What it does |
|---|---|
| `npm run dev` | Development server |
| `npm run build` / `npm start` | Production build and server |
| `npm test` | Unit and service tests (Vitest). Each run creates a temporary schema in the database named by `TEST_DATABASE_URL` (default: the local `gazette` database), and drops it afterwards |
| `npm run lint` | Type-check (`tsc --noEmit`) |
| `npm run setup` | Generate the Prisma client, apply migrations and load sample data |
| `npm run db:migrate` | Apply pending migrations (`prisma migrate deploy`) |
| `npm run db:migrate:dev` | Create a new migration after changing `schema.prisma` |
| `npm run db:seed` | Load sample data into an empty database. Refuses if the database already has bills |
| `npm run db:seed:reset` | **Erase all data** and load sample data |
| `npm run jobs:reminders` | Send "public input closes soon" reminders to followers (run daily; safe to repeat). On Vercel, the cron job in `vercel.json` does this |

## Deploying to Vercel

The app is set up for Vercel with a hosted PostgreSQL database (Neon, which Vercel's Postgres integration provides, or any other host).

1. **Import the repository** in Vercel and set **Root Directory** to `web`. Vercel runs `npm run vercel-build`, which generates the Prisma client, applies migrations, then builds.
2. **Add a database.** In the project, go to **Storage** and connect a Postgres database (Neon). The integration sets `DATABASE_URL` (pooled) and `DATABASE_URL_UNPOOLED` (direct) for you, and nothing more is needed for the database. If you use a database from elsewhere, set those two yourself.
3. **Set environment variables** in **Settings → Environment Variables**, for Production (and Preview if you use it):

   | Variable | Value |
   |---|---|
   | `DATABASE_URL` | The **pooled** connection string. Set by the Neon integration |
   | `DATABASE_URL_UNPOOLED` | The **unpooled** (direct) connection string, used only for migrations during the build. Set by the Neon integration |
   | `DIRECT_URL` | Optional. Overrides `DATABASE_URL_UNPOOLED` if set. Without either, migrations fall back to `DATABASE_URL` |
   | `APP_SECRET` | A long random value (`openssl rand -hex 32`). The app refuses the placeholder |
   | `DEMO_MODE` | `true` for a demo with sample data and simulated Ghana Card checks. The mock identity provider refuses to run in production otherwise |
   | `SEED_DEMO_DATA` | Optional. `true` loads the sample data during the build, only into an empty database (see step 5) |
   | `CRON_SECRET` | A long random value; protects the daily reminders job |
   | `ANTHROPIC_API_KEY` | Optional; enables Claude checks and screening |
   | `OPENAI_API_KEY` | Optional; lets OpenAI read uploaded bill files into parts and clauses (see below) |
   | `OPENAI_MODEL` | Optional; model for reading uploads, `gpt-5.4-mini` by default |

4. **Deploy.** The first build creates the tables.
5. **Load the sample data once.** The simplest way: add `SEED_DEMO_DATA` = `true` in Vercel's environment variables and redeploy. The build then seeds the database if (and only if) it has no bills yet, using the server's own `APP_SECRET`. You can remove the variable afterwards; it never touches a database that already has data.

   Or seed from your own machine, pointing at the hosted database's **direct** URL:

   ```bash
   DATABASE_URL="<unpooled connection string>" APP_SECRET="<the same APP_SECRET as in Vercel>" npm run db:seed
   ```

   Use **exactly the same `APP_SECRET`** as the Vercel project. Accounts are looked up by a hash keyed with it, so with a different secret the demo accounts can't sign in. If that happened, run `npm run db:seed:reset` with the right secret.

   This refuses to run if the database already has bills, so it can't wipe real data by accident.
6. **Reminders.** `vercel.json` schedules `/api/cron/reminders` daily at 06:30 UTC. The route only runs when Vercel sends the `CRON_SECRET`.

## Importing bills from files

The Clerk (Clerk's Office > New gazetted bill, or **New version** on a bill) and verified MPs (**Import bill**) can upload a PDF, Word (.docx), Markdown or text file of up to 4 MB.

- **With `OPENAI_API_KEY` set:** the server sends the file's text to OpenAI (`gpt-5.4-mini` by default; override with `OPENAI_MODEL`) with instructions to copy every clause word for word into a structured result: title, summary, sponsor, the version the document says it is, Gazette notice and date, and parts and clauses. Scanned PDFs with no text layer are sent as the PDF itself. The key is read on the server only.
- **Without it, or if the call fails:** the rule-based splitter used for pasted text runs instead, and the page says so.
- **Checked by a person before saving.** Every clause the app cannot find word for word in the file is marked for review. Nothing is saved until the person ticks that they have checked every clause and confirms. Gazetted text saved this way is frozen as version 1.0, as before.
- **Versions.** Each upload is compared with bills the person can update (every gazetted bill for the Clerk, their own drafts for an MP). A likely match can be imported as the next version: clauses are paired by heading and text, the person sees what changed, added and removed, and the new version is hash-chained like any other. On a gazetted bill this needs a public reason, never changes the gazetted text, and keeps clauses left out of the new text on the record as omitted.

## AI contradiction checks

Drafters must run checks on the exact final text before opening a change request. The Merge Panel sees the results with each request, and they are stored for audit.

- **Always:** structural checks for broken cross-references, "will" instead of "shall", and "and/or".
- **With Claude configured:** set `ANTHROPIC_API_KEY` in `.env`. The app sends the whole bill, the proposed change and the reference law library to Claude (`claude-opus-5-5` by default; override with `AI_MODEL`). It asks for structured results: conflict, warning or OK, each with an explanation and the provisions relied on. Refusals fall back to another model on the server side (`fallbacks: "default"`). If the API can't be reached, the app falls back to rule-based checks and says so.
- **Without credentials:** rule-based heuristics run instead: charging versus open-access duties, time limits that differ from the reference law, and very high penalties. The interface labels which engine ran.

AI only suggests. It never changes a bill or closes a proposal.

Reference law lives in the `ReferenceDoc` table. The seeded entries are **sample excerpts** and are marked as such. Load verified statute text before relying on the checks.

## Notifications

In-app only for now: a bell with an unread count in the top bar, and a full list at `/notifications`. People are notified when:

| Event | Who is told |
|---|---|
| A proposal is linked to a change request | The proposal's author |
| A change request is opened | The Merge Panel |
| A change request is decided | Its drafter; the authors and supporters of linked proposals; followers of the bill if it changed |
| The Merge Panel responds to a proposal directly | Its author and supporters |
| A drafter is appointed or revoked | That person |
| A proposal is published, removed, or an appeal decided | Its author |
| An appeal is lodged | Moderators other than the one who removed the proposal |
| Public input closes within 3 days | Followers of the bill (daily job) |

Nobody is told twice about the same event: the most specific message wins. For example, a supporter who also follows the bill gets the "proposal you supported" message, not both. Writing a proposal automatically follows the bill, and anyone can follow or unfollow from the bill page.

**SMS and email are not built.** SMS needs the person's phone number, but the app deliberately stores phone numbers only as one-way hashes. Sending SMS would need phone numbers stored encrypted, with consent. That is a privacy decision for the project to make first (see the PRD's open questions).

## Moderation

- **Screening.** Every new proposal is screened. Rule-based checks always run: phone numbers, email addresses, Ghana Card numbers, links, abusive words, all-capitals text and repetition. Claude also screens when configured, and is told that strong political criticism is legitimate. A flagged proposal is **held**: only its author can see it, with a "waiting for a moderator" notice. Nothing is removed automatically.
- **Reports.** Any signed-in person can report a proposal they did not write, once. Reported proposals **stay visible** until a moderator decides, so mass-reporting cannot silence someone.
- **Decisions.** Moderators publish a held proposal, keep a reported one up, or remove a proposal with a category and a reason that is sent to the author. Moderators never edit what people wrote.
- **Appeals.** The author can appeal a removal once. A **different** moderator must decide it: restore it or keep the removal, with a reason.
- **Transparency.** Each bill's decision log shows how many proposals were removed, are waiting for review, or were restored on appeal.

The abusive-word list in `src/lib/ai/screening.ts` is a placeholder. Replace it with a vetted list covering English and Ghanaian languages before launch.

## Architecture

```
src/
  app/                 Next.js App Router pages, plus actions.ts (server actions)
    bills/[slug]/      Bill reader, and akn/ (Akoma Ntoso XML export)
    drafting/[slug]/   Drafting Room
    merge/             Merge Panel
    dashboard/         Leadership dashboard and appointments
    moderation/        Moderation queue and appeals
    notifications/     Notification list
    signin/ demo/      Ghana Card verification; demo accounts
  components/          Top bar, density switch, modal, toasts, diff, flags, icons
  lib/
    services/          Domain logic: identity, proposals, drafting, merge, appointments, versions,
                       notifications, moderation, audit
    ai/                rules.ts, claude.ts, checks.ts (contradiction checks); screening.ts (moderation pre-screen)
    identity/          Identity provider interface + mock NIA provider
    permissions.ts     Who can do what
    queries.ts         Read models for pages
prisma/
  schema.prisma        Data model
  seed.ts              Sample data
tests/                 Vitest tests for services and rules
```

All writes go through `src/lib/services/*`, which enforce permissions and validation, run multi-row changes in transactions, and write the audit log. Server actions in `src/app/actions.ts` are thin wrappers around them.

### What the code enforces

- **One person, one account and one support.** Ghana Card and phone numbers are stored only as HMAC-SHA256 hashes keyed with `APP_SECRET`. Support has a unique key per person and proposal.
- **Neutral officials.** The Clerk, Speaker and admins cannot propose or add support.
- **Scoped drafting.** Drafting rights come from per-bill appointments with an expiry. Clerks can draft on any bill.
- **Separation of duties.** The author of a change request cannot decide it. Each request can be decided only once.
- **Checked text only.** A change request must reference a check run whose text hash matches the submitted text.
- **No stale merges.** A request can't be merged if the clause changed after it was opened.
- **Tamper-evident history.** Each version stores a SHA-256 hash over the full clause snapshot and the previous hash. `verifyChain()` detects any edit.
- **Every decision recorded.** Every decision needs a public reason, appears in the bill's decision log and updates the linked proposals.
- **Sessions.** Random tokens in an HttpOnly, SameSite=Lax cookie; only their SHA-256 hash is stored in the database.
- **Sign-in codes.** One-time codes expire after 10 minutes and lock after 5 wrong attempts.

## Before production

| Area | Status | What's needed |
|---|---|---|
| NIA verification | Mock provider | A contract with NIA or an approved verification service; implement `IdentityProvider` with card lookup and liveness |
| SMS one-time codes | Logged to console | An SMS gateway in `sendOtp` |
| Database | PostgreSQL, with migrations | Backups and point-in-time recovery on the hosted database; restrict network access |
| Rate limiting | Per-user proposal limit only | Limits at the edge (WAF or API gateway) on sign-in and actions |
| Demo mode | On by default in `.env.example` | Set `DEMO_MODE` to anything except `true`. The mock provider refuses to run in production otherwise |
| Reference law library | Sample excerpts | Load verified Acts, Legislative Instruments and the Constitution |
| Data protection | — | Register with the Data Protection Commission (Act 843); complete the DPIA in the PRD |

## Not built yet (see PRD release plan)

- SMS, email and WhatsApp notifications (in-app notifications are built)
- Organisation memoranda uploads
- Ghanaian-language translations
- AI theme clustering (themes are seeded) and the AI leadership brief
- USSD and voice-note proposals
- Multi-clause change requests and real-time co-editing
- Two-person approval for high-impact clauses
- The open data API
