# Ghazette web app

The working application behind the [Ghazette PRD](../docs/PRD.md). Citizens register with an email and password, read gazetted bills clause by clause and propose or support changes. Appointed drafters turn proposals into change requests, checked for contradictions. The Merge Panel decides each change with a public reason, and every merge creates a new hash-chained version of the bill. Leadership gets a dashboard and appoints drafters.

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

Open **Sign up** to register with your name, birth date, region, constituency, email, Ghanaian phone and a password of 12–128 characters. A Ghana Card number is optional. Sign in with email and password, or use the registered NIA number, phone and password. Details are self-reported, so a new account can read, propose and reply, but **voting and support need a verified identity**: verify with a Ghana Card under *Account → Identity* (simulated in demo mode; use a made-up number). Public profiles default to private. The demo account picker is separate. Passwordless web login is disabled. See [the administration plan](../docs/ADMINISTRATION.md) for administrator access and migration of legacy accounts.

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
   | `SMS_PROVIDER`, `AT_USERNAME`, `AT_API_KEY`, `CHANNEL_WEBHOOK_SECRET` | Optional; turn on USSD and SMS (see [SMS and USSD](#sms-and-ussd)) |
   | `AT_SENDER_ID`, `USSD_CODE`, `SMS_SHORTCODE`, `PUBLIC_SITE_URL` | Optional extras for SMS and USSD |
   | `NEXT_PUBLIC_SENTRY_DSN` | Optional; turns on error monitoring (see [Checks and error monitoring](#checks-and-error-monitoring)) |
   | `SENTRY_AUTH_TOKEN`, `SENTRY_ORG`, `SENTRY_PROJECT` | Optional; upload source maps so Sentry shows readable stack traces |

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

A bell with an unread count in the top bar, a full list at `/notifications`, and optional email (below). People are notified when:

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
| The Clerk records a stage, or the bill gets a new version | Followers of the bill |
| Someone replies to a proposal or reply | Its author |

Nobody is told twice about the same event: the most specific message wins. For example, a supporter who also follows the bill gets the "proposal you supported" message, not both. Writing a proposal automatically follows the bill, and anyone can follow or unfollow from the bill page.

**SMS:** people who asked for SMS alerts on a bill (through USSD) get a text when the Clerk records a stage, and when votes close within 3 days. See [SMS and USSD](#sms-and-ussd).

### Email

Every notification above can also go by email. In `/account` → *Email notifications* a person adds an address (with a consent tick), confirms it from the link we send, and chooses:

- **How often:** as it happens, a daily digest, or a weekly digest (digests go out with the 06:30 GMT cron).
- **What:** bills I follow (stages, new versions) · replies to me · decisions on my proposals and moderation · input closing soon · account and official work.

Data protection: the address is stored encrypted (AES-256-GCM with the `APP_SECRET`-derived key) and looked up by keyed hash; nothing but the confirmation link is sent until it's confirmed; unconfirmed addresses are deleted after 7 days and sent emails after a week. Every email has a footer unsubscribe link and RFC 8058 `List-Unsubscribe` headers, so Gmail and others show one-click unsubscribe; unsubscribing deletes the address. The address is in the data export and is deleted with the account.

Emails are written to an outbox inside the transaction that caused them (`EmailOutbox`) and sent right after the response, then by the daily cron, which also retries failures. Code: `src/lib/services/email.ts` (rules), `src/lib/email/sender.ts` (providers), `src/lib/email/templates.ts`.

**Turning it on.** Email is off, and the account page hides the setting, until a provider is configured. With [Resend](https://resend.com) (or [Brevo](https://brevo.com)): create an account, verify a sending domain (add the DNS records it gives you), create an API key, and set in Vercel → Project → Settings → Environment Variables:

| Variable | Value |
|---|---|
| `EMAIL_PROVIDER` | `resend` (or `brevo`) |
| `RESEND_API_KEY` | API key (or `BREVO_API_KEY` for Brevo) |
| `EMAIL_FROM` | e.g. `Ghazette <alerts@your-domain>`, on the verified domain |
| `EMAIL_REPLY_TO` | Optional |
| `PUBLIC_SITE_URL` | Optional; base URL for links (defaults to the Vercel production domain) |

`EMAIL_PROVIDER=console` logs emails instead of sending them (development and demo only).

## SMS and USSD

For people without a smartphone or data. Off unless a provider is configured; the webhooks answer 404 and nothing is queued for sending until then.

**What people can do by dialling the USSD code** (menus fit 182 characters, digits only, `0` back, `00` home):

- Browse bills before Parliament (those open for votes first) and read the bill's summary.
- Go through clauses one by one, reading the plain-language summary (or the text, when there is none yet), and ask for the full clause by SMS.
- Vote **support / oppose / unsure** on a clause with an optional short reason. This calls the same `castClauseVote` as the website, so the same rules apply: one vote per verified person per clause, only while public input is open, officials can't vote.
- Verify with a Ghana Card the first time they vote: a short consent screen (with "SMS me the full notice"), then the card's 10 digits. The mobile network vouches for the phone number, which is the USSD equivalent of the web's one-time code. Several people can share one phone, each with their own card ("Use another Ghana Card"). A card already verified with a different phone is refused.
- Change the region their votes count under in regional totals.
- Turn SMS alerts on or off per bill, after agreeing to keep their number for that purpose.
- Data rights: privacy notice by SMS, "SMS me what you hold", stop alerts and delete the number, delete the account (same rules as the web: office holders and MPs can't self-delete).

**Texts people can send** to the shortcode: `STOP` (ends all alerts and deletes the number), `DATA`, `PRIVACY`, `HELP`.

**Personal data.** Lookups use only the keyed hash of the number, as on the web. Sending a text needs the number itself, so it is stored **encrypted** (AES-256-GCM, key derived from `APP_SECRET`) only while the person wants alerts (`PhoneContact`), or until a text they asked for is sent (`SmsOutbox`, deleted a week after). `STOP`, deleting phone data or deleting the account removes it (unless another live account shares that phone). The account export includes the number and alert subscriptions. USSD sessions are deleted after 30 minutes. The audit log records consent, subscriptions and stops against a contact id, never the number.

**How it works.** `src/lib/channels/gateway.ts` defines a provider-neutral `PhoneGateway`; `africastalking.ts` is the first adapter and `console.ts` logs texts for development. Texts are written to `SmsOutbox` inside the transaction that caused them and sent right after the response (and retried by the daily cron), so an alert is never sent for a change that rolled back. The menu is in `src/lib/channels/ussd.ts`; its screen stack is saved per session so a vote is cast exactly once.

**Setting it up with Africa's Talking** (USSD and SMS on MTN, Telecel and AirtelTigo in Ghana):

1. Create an Africa's Talking account and an app; note the **username** and generate an **API key**.
2. Ask Africa's Talking for a **USSD code** for Ghana (a shared code such as `*920*NN#` is quickest; a dedicated code takes longer and costs more), and an **SMS sender ID** or two-way **shortcode** for incoming keywords.
3. In Vercel, set `SMS_PROVIDER=africastalking`, `AT_USERNAME`, `AT_API_KEY`, `CHANNEL_WEBHOOK_SECRET` (`openssl rand -hex 32`), and optionally `AT_SENDER_ID`, `USSD_CODE` (shown in texts) and `SMS_SHORTCODE`. Redeploy.
4. In the Africa's Talking dashboard, set the callback URLs, each ending in `?key=<CHANNEL_WEBHOOK_SECRET>`:
   - USSD: `https://<your domain>/api/channels/africastalking/ussd?key=…`
   - Incoming messages: `https://<your domain>/api/channels/africastalking/sms?key=…`
   - Delivery reports: `https://<your domain>/api/channels/africastalking/delivery?key=…`

Use the username `sandbox` with a sandbox API key to try it in Africa's Talking's simulator first. Locally, `SMS_PROVIDER=console` logs texts instead of sending them, and you can post to the USSD webhook with curl:

```bash
curl -d "sessionId=s1&phoneNumber=%2B233244000000&text=" localhost:3000/api/channels/console/ussd
curl -d "sessionId=s1&phoneNumber=%2B233244000000&text=1" localhost:3000/api/channels/console/ussd
```

Adding another provider (Hubtel, Arkesel, mNotify) means one more class implementing `PhoneGateway` and a line in `phoneGateway()`.

## Design

Two registers share one set of tokens (`src/app/globals.css`, the "Ghazette redesign" section): public pages read like a quality newspaper on paper-coloured ground; the officials' desks are dense, quiet tools under a dark desk bar that switches between the desks a person can use. Type: the blackletter wordmark, Newsreader for the text of the law, Inter for the interface.

- **Clause fingerprint** (`src/components/viz.tsx`, data in `src/lib/fingerprint.ts`): one bar per clause. Height is how many verified people took part (votes and proposals); colour is where the clause stands: settled, debated (open proposals or a change request), amended since the Gazette, or possible conflict (two change requests on the clause, or an AI check flagged a conflict).
- **Stage rail, meters, region tiles** (16 regions on a rough geographic grid, shaded by rank).
- **Desks** (`src/components/Desk.tsx`) open on a headline sentence and key figures, then *Needs you now*, worked out on the server from the record: for example a first reading that passed without being recorded, a Speaker's approval waiting for its Gazette notice, a returned gazettement request, or competing change requests on one clause.

Public pages: the front page (`/`), **What it means for me** (`/bills/[slug]/for-me`: choose who you are, kept on your device, and get cited plain-language points with each clause's status) and **Compare** (`/compare`: version with version, including what the open change requests would do; bill with existing law from the reference library, with differing time limits highlighted; bill with another bill).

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
    signin/ signup/    Password access and account registration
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

- **Only verified people are counted.** Clause votes and support need an account verified with a Ghana Card, and a card can verify one account. Vote results, support counts, theme sizes, regional figures and participant totals leave out accounts that are not verified, including anything they voted for before this rule. Where no identity provider is configured, web voting is closed to password accounts.
- **One support per account and proposal.** Password registration does not establish a unique person. NIA identifiers are optional keyed fingerprints. Registration contact details are encrypted separately from verified phone and email channels.
- **Neutral officials.** The Clerk, Speaker and admins cannot propose or add support.
- **Scoped drafting.** Drafting rights come from per-bill appointments with an expiry. Clerks can draft on any bill.
- **Separation of duties.** The author of a change request cannot decide it. Each request can be decided only once.
- **Checked text only.** A change request must reference a check run whose text hash matches the submitted text.
- **No stale merges.** A request can't be merged if the clause changed after it was opened.
- **Tamper-evident history.** Each version stores a SHA-256 hash over the full clause snapshot and the previous hash. `verifyChain()` detects any edit.
- **Every decision recorded.** Every decision needs a public reason, appears in the bill's decision log and updates the linked proposals.
- **Sessions.** Random tokens in an HttpOnly, SameSite=Lax cookie; only their SHA-256 hash is stored in the database.
- **Sign-in codes.** One-time codes expire after 10 minutes and lock after 5 wrong attempts.

## Checks and error monitoring

**Automated checks.** `.github/workflows/ci.yml` runs on every pull request and every push to `main`, against a throwaway PostgreSQL 16:
Prisma schema validation, a check that the migrations match `schema.prisma`, the type check, the tests, `prisma migrate deploy` on an empty database, and a production build.
To stop a failing branch reaching production, protect `main` in GitHub (**Settings → Branches → Add rule** for `main`): tick **Require status checks to pass** and pick **checks**.

**Error monitoring (Sentry).** Off unless a DSN is set. To turn it on, create a Next.js project in Sentry and add `NEXT_PUBLIC_SENTRY_DSN` in Vercel (Production, and Preview if you like), then redeploy.
Server errors, failed requests and browser errors are then reported; the browser only downloads the Sentry SDK when the DSN is set.
Privacy: no IP addresses, cookies, headers, request bodies or user ids are sent, there is no session replay, and Ghana Card and phone numbers are stripped from messages (`src/lib/monitoring.ts`).
Optional: `SENTRY_AUTH_TOKEN`, `SENTRY_ORG` and `SENTRY_PROJECT` upload source maps during the build; `NEXT_PUBLIC_SENTRY_TRACES_SAMPLE_RATE` (e.g. `0.1`) turns on performance tracing (default off).

## Before production

| Area | Status | What's needed |
|---|---|---|
| NIA verification | Mock provider | A contract with NIA or an approved verification service; connect the gateway below and verify liveness |
| SMS one-time codes | Exposed only in mock mode | Configure the approved gateway below |
| USSD identity | Ghana Card checked with the mock provider; phone vouched for by the network | The real provider should also check with the operator that the SIM is registered to that Ghana Card |
| Database | PostgreSQL, with migrations | Backups and point-in-time recovery on the hosted database; restrict network access |
| Rate limiting | Per-user proposal limit only | Limits at the edge (WAF or API gateway) on sign-in and actions |
| Demo mode | On by default in `.env.example` | Set `DEMO_MODE` to anything except `true`. The mock provider refuses to run in production otherwise |
| Reference law library | Sample excerpts | Load verified Acts, Legislative Instruments and the Constitution |
| Email | Off until configured | A Resend or Brevo account with a verified sending domain (see [Email](#email)) |
| Data protection | — | Register with the Data Protection Commission (Act 843); complete the DPIA in the PRD |

## Not built yet (see PRD release plan)

- Organisation memoranda uploads
- AI theme clustering (themes are seeded) and the AI leadership brief
- Voice-note proposals, and full proposals over USSD (clause votes with a reason are built)
- Multi-clause change requests and real-time co-editing
- Two-person approval for high-impact clauses
- The open data API

## Bill guide and parliamentary records

Run `npm run db:migrate` and regenerate Prisma Client when upgrading. The new privacy notice requires renewed consent. In-flight codes from previous versions must be requested again.

The home page stores one optional topic locally. Select the empty option to clear it. The bill guide reads current English text through browser speech synthesis. Local answers and impact screening use keyword matching. They can miss provisions. Readers can review the source and open the proposal editor directly.

With `OPENAI_API_KEY`, signed-in users can ask questions about gazetted bills and improve a proposal reason. The guide uses `OPENAI_MODEL` with Chat Completions JSON output. It shares the entered text and selected public excerpts with OpenAI. Only results with matching quotes appear. This checks attribution, not legal reasoning. Review provider retention, add a shared edge rate limit and set spending caps before launch. The in-process limiter is per instance.

### Reviewed data

The server reads a JSON snapshot from `GAZETTE_RECORDS_FILE`. Set `GAZETTE_RECORDS_SHA256` to the SHA-256 hex digest of the reviewed UTF-8 file. Deploy both together. An incorrect digest or invalid schema blocks reading the snapshot. Leave both unset for an empty library. Keep the file outside the public directory.

Use the Clerk's existing import workflow for bill text. After independent review against the official source, prepare a snapshot following `src/lib/records.ts`. Each array is optional. All entries need an HTTPS `source`, a public `reviewer` and an ISO calendar `date`. Except for acts, include the existing bill's `slug` and exact `version` string.

| Array | Additional fields |
| --- | --- |
| publications | title and reference for the official publication |
| translations | language as displayed in the reader, clause key, exact original text and reviewed summary |
| votes | division, member, constituency and vote (For, Against, Abstained or Absent) |
| opinions | clause key, constituency, centroid lat and lon, integer support, oppose and unsure counts |
| acts | citation, title and text |

Use only consented, deduplicated aggregate counts. Check suppression across releases and totals before publishing. Do not include identifiers or infer a constituency from a user's region. The source review establishes provenance. The checksum only detects changes. The library supplies drafting checks when loaded. The record page is at `/insights`.

### Identity and alerts

For live use, turn off demo mode and set `IDENTITY_PROVIDER=gateway`, `IDENTITY_GATEWAY_URL` (HTTPS origin) and `IDENTITY_GATEWAY_TOKEN` (server-only bearer token). This adapter requires an approved provider bridge. POST /verify receives pin and phone in local format. The bridge must conduct a fresh, transaction-bound liveness check, card lookup and SIM match, and return boolean verified, liveness and simMatch, a valid region and optional fullName. POST /otp receives phone and code and must return boolean accepted. Block logging of request bodies and complete provider certification before enabling the bridge.

For optional WhatsApp digests configure `WHATSAPP_TOKEN`, `WHATSAPP_NUMBER_ID`, `WHATSAPP_API_VERSION` (vN.N) and `WHATSAPP_TEMPLATE` for an approved en_US template with three body counts in order of closing reminders, bill updates and proposal decisions. Users opt in with the registered number in Account. The existing reminders cron and CLI send digests. Schedule one runner. Monitor failures and the 500-account batch ceiling. API acceptance does not confirm handset delivery. A worker interruption during dispatch may lose a digest and retries after ambiguous network errors may duplicate one. In-app alerts remain available.
