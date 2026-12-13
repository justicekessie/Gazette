import type { PlainSummary, User } from "@prisma/client";
import { db } from "../db";
import { hmac, sha256 } from "../crypto";
import { DomainError } from "../errors";
import { REGIONS, stageLabel, VOTE_STANCES, type VoteStance } from "../domain";
import { inputOpen } from "../permissions";
import { PRIVACY_NOTICE_VERSION } from "../privacy";
import { audit } from "../services/audit";
import { deleteAccount, setRegion } from "../services/account";
import { castClauseVote } from "../services/clause-votes";
import {
  accountsForPhone, contactFor, deletePhoneData, enqueueSms, hasAlertConsent, phoneDataSummary, phoneId, siteLink,
  subscribeBill, unsubscribeBill, verifyCardByPhone, type PhoneId,
} from "../services/phone";

/**
 * The USSD menu. Each keypress is a separate request; the screen stack lives in UssdSession so that an
 * action (a vote, a registration) runs exactly once, on the request that chose it.
 *
 * Screens must fit a basic phone: at most USSD_MAX characters, numbered options, digits only (plus a
 * short free-text reason, which basic phones can type). "0" goes back and "00" goes home everywhere.
 */
export const USSD_MAX = 182;
const BILLS_PER_PAGE = 4;
const CLAUSES_PER_PAGE = 5;
const REGIONS_PER_PAGE = 8;
const REASON_MAX = 140;

type Screen =
  | { s: "home" }
  | { s: "bills"; page: number }
  | { s: "bill"; billId: string }
  | { s: "about"; billId: string }
  | { s: "clauses"; billId: string; page: number }
  | { s: "clause"; billId: string; clauseId: string }
  | { s: "reason"; billId: string; clauseId: string; stance: VoteStance }
  | { s: "consent"; then: Screen | null }
  | { s: "card"; then: Screen | null }
  | { s: "alertConsent"; billId: string }
  | { s: "alerts" }
  | { s: "region" }
  | { s: "regionPick"; page: number }
  | { s: "data" }
  | { s: "deleteConfirm" };

interface State {
  stack: Screen[];
  /** The account acting in this session (several people can share one phone). */
  userId?: string;
  /** One line shown above the next screen, e.g. "Vote saved." */
  flash?: string;
}

interface Ctx { phone: PhoneId; state: State; user: User | null; accounts: User[] }

export interface UssdReply { text: string; end: boolean }

/** Handle one USSD request. `text` is the provider's cumulative input ("1*2*3"). */
export async function handleUssd(provider: string, req: { sessionId: string; phone: string; text: string }): Promise<UssdReply> {
  const phone = phoneId(req.phone);
  if (!phone) return { text: "Gazette is for Ghanaian mobile numbers.", end: true };

  const row = await db.ussdSession.findUnique({ where: { id: req.sessionId } });
  if (row && row.phoneHash !== phone.hash) return { text: "Session error. Please dial again.", end: true };
  const state: State = row ? JSON.parse(row.state) : { stack: [{ s: "home" }] };
  const input = newInput(row?.lastDigest ?? null, req.text);

  const accounts = await accountsForPhone(phone.hash);
  const ctx: Ctx = { phone, state, accounts, user: pickUser(state, accounts) };

  let reply: UssdReply;
  try {
    const ended = input === null ? null : await handle(ctx, input.trim());
    reply = ended ?? (await render(ctx));
  } catch (e) {
    if (!(e instanceof DomainError)) {
      console.error(e);
      reply = { text: "Sorry, something went wrong. Please dial again.", end: true };
    } else {
      state.flash = e.message;
      reply = await render(ctx);
    }
  }

  const data = { lastDigest: textDigest(req.text), state: JSON.stringify(state), phoneHash: phone.hash };
  if (reply.end) await db.ussdSession.deleteMany({ where: { id: req.sessionId } });
  else await db.ussdSession.upsert({ where: { id: req.sessionId }, create: { id: req.sessionId, provider, ...data }, update: data });
  return { text: reply.text.slice(0, USSD_MAX), end: reply.end };
}

/**
 * We keep only a keyed digest of the provider's cumulative text, never the text: it can contain the
 * Ghana Card digits typed earlier in the session.
 */
export function textDigest(text: string) {
  return `${text.length}:${hmac(`ussd:${text}`)}`;
}

/**
 * What was typed on this request, from the cumulative text and the digest of the previous one.
 * Null on the first request of a session and on a retry of the same request.
 */
export function newInput(lastDigest: string | null, text: string): string | null {
  if (lastDigest === null) return text === "" ? null : text.split("*").pop()!; // dialled with input, e.g. *920*44*1#
  if (textDigest(text) === lastDigest) return null;
  const len = Number(lastDigest.slice(0, lastDigest.indexOf(":")));
  if (len === 0) return text;
  if (text.length > len && text[len] === "*" && textDigest(text.slice(0, len)) === lastDigest) return text.slice(len + 1);
  return text.split("*").pop()!;
}

function pickUser(state: State, accounts: User[]): User | null {
  if (state.userId) return accounts.find((a) => a.id === state.userId) ?? null;
  return accounts.length === 1 ? accounts[0] : null;
}

const top = (st: State) => st.stack[st.stack.length - 1];
const push = (st: State, s: Screen) => { st.stack.push(s); };
const pop = (st: State) => { if (st.stack.length > 1) st.stack.pop(); };
const replace = (st: State, s: Screen) => { st.stack[st.stack.length - 1] = s; };

/** A screen that needs a verified, consented person: go through consent and card entry first. */
function needUser(ctx: Ctx, then: Screen) {
  if (ctx.user && ctx.user.consentVersion === PRIVACY_NOTICE_VERSION) return push(ctx.state, then);
  push(ctx.state, { s: "consent", then });
}

async function handle(ctx: Ctx, input: string): Promise<UssdReply | null> {
  const st = ctx.state;
  const cur = top(st);
  st.flash = undefined;

  // Free-text screens first: there "0" means skip, not back.
  if (cur.s === "reason") {
    const reason = input === "0" || input === "" ? undefined : input.slice(0, REASON_MAX);
    if (!ctx.user) { pop(st); return null; }
    await castClauseVote(ctx.user, { billSlug: await slugOf(cur.billId), clauseKey: await keyOf(cur.clauseId), stance: cur.stance, reason, channel: "ussd" });
    pop(st);
    st.flash = `Vote saved: ${STANCE_LABEL[cur.stance]}.`;
    return null;
  }
  if (cur.s === "card" && input !== "0" && input !== "00") {
    const { user, isNew } = await verifyCardByPhone(ctx.phone, input, true);
    st.userId = user.id;
    ctx.user = user;
    pop(st);
    st.flash = isNew ? `Verified. Welcome, citizen of ${user.region}.` : "Verified.";
    if (cur.then) push(st, cur.then);
    return null;
  }

  if (input === "00") { st.stack = [{ s: "home" }]; return null; }
  if (input === "0") {
    if (cur.s === "home") return { text: "Thank you for taking part in Gazette.", end: true };
    pop(st);
    return null;
  }
  const n = Number(input);

  switch (cur.s) {
    case "home":
      if (n === 1) push(st, { s: "bills", page: 0 });
      else if (n === 2) push(st, { s: "alerts" });
      else if (n === 3) needUser(ctx, { s: "region" });
      else if (n === 4) push(st, { s: "data" });
      else if (n === 5 && ctx.accounts.length) push(st, { s: "consent", then: null });
      else st.flash = "Choose a number from the list.";
      return null;

    case "bills": {
      const bills = await activeBills();
      if (n === 9 && (cur.page + 1) * BILLS_PER_PAGE < bills.length) { replace(st, { s: "bills", page: cur.page + 1 }); return null; }
      const b = bills[cur.page * BILLS_PER_PAGE + n - 1];
      if (n >= 1 && n <= BILLS_PER_PAGE && b) push(st, { s: "bill", billId: b.id });
      else st.flash = "Choose a number from the list.";
      return null;
    }

    case "bill":
      if (n === 1) push(st, { s: "about", billId: cur.billId });
      else if (n === 2) push(st, { s: "clauses", billId: cur.billId, page: 0 });
      else if (n === 3) {
        const c = await contactFor(ctx.phone.hash);
        if (c?.subscriptions.some((s) => s.billId === cur.billId)) {
          await unsubscribeBill(ctx.phone.hash, cur.billId);
          st.flash = "SMS alerts for this bill are off.";
        } else if (await hasAlertConsent(ctx.phone.hash)) {
          await subscribeBill(ctx.phone, cur.billId, false);
          st.flash = "SMS alerts on. Text STOP to end.";
        } else push(st, { s: "alertConsent", billId: cur.billId });
      } else st.flash = "Choose a number from the list.";
      return null;

    case "about":
      if (n === 1) {
        const b = await db.bill.findUniqueOrThrow({ where: { id: cur.billId } });
        await enqueueSms(db, { hash: ctx.phone.hash, local: ctx.phone.local }, `${b.title}: ${b.summary}`.slice(0, 400) + ` ${siteLink(`/bills/${b.slug}`)}`, "requested");
        st.flash = "Sent by SMS.";
      }
      return null;

    case "clauses": {
      const clauses = await clausesOf(cur.billId);
      if (n === 9 && (cur.page + 1) * CLAUSES_PER_PAGE < clauses.length) { replace(st, { ...cur, page: cur.page + 1 }); return null; }
      const c = clauses[cur.page * CLAUSES_PER_PAGE + n - 1];
      if (n >= 1 && n <= CLAUSES_PER_PAGE && c) push(st, { s: "clause", billId: cur.billId, clauseId: c.id });
      else st.flash = "Choose a number from the list.";
      return null;
    }

    case "clause": {
      const bill = await db.bill.findUniqueOrThrow({ where: { id: cur.billId } });
      if (n >= 1 && n <= 3) {
        if (!inputOpen(bill)) { st.flash = "Voting is closed for this bill."; return null; }
        needUser(ctx, { s: "reason", billId: cur.billId, clauseId: cur.clauseId, stance: VOTE_STANCES[n - 1] });
      } else if (n === 4) {
        const c = await db.clause.findUniqueOrThrow({ where: { id: cur.clauseId }, include: { plainSummary: true } });
        const summary = approvedSummary(c);
        const plain = summary ? `Unofficial summary: ${summary} ` : "";
        await enqueueSms(db, { hash: ctx.phone.hash, local: ctx.phone.local }, `${bill.title}, clause ${c.num} (${c.heading}). ${plain}Text: ${c.text}`, "requested");
        st.flash = "Sent by SMS.";
      } else if (n === 5) {
        const clauses = await clausesOf(cur.billId);
        const next = clauses[clauses.findIndex((c) => c.id === cur.clauseId) + 1];
        if (next) replace(st, { ...cur, clauseId: next.id });
        else st.flash = "That was the last clause.";
      } else st.flash = "Choose a number from the list.";
      return null;
    }

    case "consent":
      if (n === 1) {
        if (!cur.then || !ctx.user || ctx.accounts.length > 1) { replace(st, { s: "card", then: cur.then }); return null; }
        // A known account that only needs to agree to the current notice.
        await verifyCardByPhoneConsent(ctx.user);
        ctx.user.consentVersion = PRIVACY_NOTICE_VERSION;
        replace(st, cur.then);
      } else if (n === 2) {
        await enqueueSms(db, { hash: ctx.phone.hash, local: ctx.phone.local }, privacySms(), "requested");
        st.flash = "Notice sent by SMS.";
      }
      return null;

    case "alertConsent":
      if (n === 1) {
        await subscribeBill(ctx.phone, cur.billId, true);
        pop(st);
        st.flash = "SMS alerts on. Text STOP to end.";
      }
      return null;

    case "alerts": {
      const c = await contactFor(ctx.phone.hash);
      const sub = c?.subscriptions[n - 1];
      if (sub) { await unsubscribeBill(ctx.phone.hash, sub.billId); st.flash = "Alerts for that bill are off."; }
      else st.flash = "Choose a number from the list.";
      return null;
    }

    case "region":
      if (n === 1) push(st, { s: "regionPick", page: 0 });
      return null;

    case "regionPick": {
      if (n === 9 && (cur.page + 1) * REGIONS_PER_PAGE < REGIONS.length) { replace(st, { s: "regionPick", page: cur.page + 1 }); return null; }
      const region = REGIONS[cur.page * REGIONS_PER_PAGE + n - 1];
      if (!(n >= 1 && n <= REGIONS_PER_PAGE && region) || !ctx.user) { st.flash = "Choose a number from the list."; return null; }
      await setRegion(ctx.user.id, region);
      ctx.user.region = region;
      pop(st);
      st.flash = "Region saved.";
      return null;
    }

    case "data":
      if (n === 1) {
        await enqueueSms(db, { hash: ctx.phone.hash, local: ctx.phone.local }, privacySms(), "requested");
        st.flash = "Notice sent by SMS.";
      } else if (n === 2) {
        await enqueueSms(db, { hash: ctx.phone.hash, local: ctx.phone.local }, await phoneDataSummary(ctx.phone.hash), "requested");
        st.flash = "Sent by SMS.";
      } else if (n === 3) {
        const r = await db.$transaction((tx) => deletePhoneData(tx, ctx.phone.hash));
        st.flash = r.contact ? "Alerts stopped. Number deleted." : "This number gets no alerts.";
      } else if (n === 4 && ctx.user) push(st, { s: "deleteConfirm" });
      else st.flash = "Choose a number from the list.";
      return null;

    case "deleteConfirm":
      if (n === 1 && ctx.user) {
        await deleteAccount(ctx.user, "DELETE");
        return { text: "Your Gazette account is deleted. Published contributions stay on the record as by Former participant.", end: true };
      }
      pop(st);
      return null;

    default:
      return null;
  }
}

async function verifyCardByPhoneConsent(user: User) {
  await db.$transaction(async (tx) => {
    await tx.user.update({ where: { id: user.id }, data: { consentVersion: PRIVACY_NOTICE_VERSION, consentedAt: new Date() } });
    await audit(user.id, "account.consent", `user:${user.id}`, { version: PRIVACY_NOTICE_VERSION, channel: "ussd" }, tx);
  });
}

function privacySms() {
  return `Gazette privacy: we keep coded fingerprints of your Ghana Card and phone, your region and your votes. Alert numbers are kept encrypted until you text STOP. Full notice: ${siteLink("/privacy")}`;
}

const STANCE_LABEL: Record<VoteStance, string> = { support: "Support", oppose: "Oppose", unsure: "Unsure" };

/* ---------- data ---------- */

/**
 * The clause's plain-language summary, only once a sponsor or the Clerk approved it and only if it was
 * written for the clause's current wording (a stale one could mislead on a screen with no room to say so).
 */
// sha256(text) is summaries.clauseSourceHash, computed here so USSD does not load the OpenAI client.
function approvedSummary(c: { text: string; plainSummary: PlainSummary | null }) {
  const s = c.plainSummary;
  return s && s.status === "approved" && s.sourceHash === sha256(c.text) ? s.text : null;
}

/** Bills on the House record that are still moving: open-for-input first, then newest. */
async function activeBills() {
  const bills = await db.bill.findMany({
    where: { track: "gazetted", stage: { notIn: ["passed", "assent"] } },
    orderBy: [{ gazettedAt: "desc" }, { createdAt: "desc" }],
    select: { id: true, title: true, stage: true, track: true, inputOpensAt: true, inputClosesAt: true },
  });
  return bills.sort((a, b) => Number(inputOpen(b)) - Number(inputOpen(a)));
}

async function clausesOf(billId: string) {
  return db.clause.findMany({ where: { billId }, orderBy: { order: "asc" }, select: { id: true, num: true, heading: true } });
}

async function slugOf(billId: string) { return (await db.bill.findUniqueOrThrow({ where: { id: billId }, select: { slug: true } })).slug; }
async function keyOf(clauseId: string) { return (await db.clause.findUniqueOrThrow({ where: { id: clauseId }, select: { key: true } })).key; }

/* ---------- rendering ---------- */

export function short(s: string, max: number) {
  const t = s.replace(/\s+/g, " ").trim();
  return t.length <= max ? t : `${t.slice(0, max - 1).trimEnd()}…`;
}

/** Join a screen: the body is cut down so the options always fit. */
export function screen(body: string[], options: string[], flash?: string) {
  const head = flash ? [flash] : [];
  const tail = options.join("\n");
  const room = USSD_MAX - tail.length - head.join("\n").length - (head.length ? 1 : 0) - 1;
  const full = body.map((l) => l.replace(/\s+/g, " ").trim()).filter(Boolean).join("\n");
  const max = Math.max(10, room);
  const text = full.length <= max ? full : `${full.slice(0, max - 1).trimEnd()}…`;
  return [...head, text, tail].filter(Boolean).join("\n");
}

function dmy(d: Date) {
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
}

async function render(ctx: Ctx): Promise<UssdReply> {
  const st = ctx.state, cur = top(st), flash = st.flash;
  st.flash = undefined;
  const con = (body: string[], options: string[]) => ({ text: screen(body, options, flash), end: false });

  switch (cur.s) {
    case "home": {
      const opts = ["1 Bills & clause votes", "2 My SMS alerts", "3 My region", "4 My data & privacy"];
      if (ctx.accounts.length) opts.push("5 Use another Ghana Card");
      return con(["Gazette: bills before Parliament"], [...opts, "0 Exit"]);
    }
    case "bills": {
      const bills = await activeBills();
      if (!bills.length) return con(["No bills are before Parliament right now."], ["0 Back"]);
      const page = bills.slice(cur.page * BILLS_PER_PAGE, (cur.page + 1) * BILLS_PER_PAGE);
      const more = (cur.page + 1) * BILLS_PER_PAGE < bills.length;
      const lines = page.map((b, i) => `${i + 1} ${inputOpen(b) ? "*" : ""}${short(b.title.replace(/,? \d{4}$/, ""), 32)}`);
      return con(["Bills (* = open for votes)"], [...lines, ...(more ? ["9 More"] : []), "0 Back"]);
    }
    case "bill": {
      const b = await db.bill.findUniqueOrThrow({ where: { id: cur.billId } });
      const subscribed = (await contactFor(ctx.phone.hash))?.subscriptions.some((s) => s.billId === b.id);
      const status = inputOpen(b) ? `Votes open till ${dmy(b.inputClosesAt!)}` : `Stage: ${stageLabel(b.stage)}`;
      return con([short(b.title, 70), status], ["1 About", "2 Clauses & vote", subscribed ? "3 Stop SMS alerts" : "3 Get SMS alerts", "0 Back 00 Home"]);
    }
    case "about": {
      const b = await db.bill.findUniqueOrThrow({ where: { id: cur.billId } });
      return con([b.summary], ["1 SMS me this", "0 Back"]);
    }
    case "clauses": {
      const clauses = await clausesOf(cur.billId);
      const page = clauses.slice(cur.page * CLAUSES_PER_PAGE, (cur.page + 1) * CLAUSES_PER_PAGE);
      const more = (cur.page + 1) * CLAUSES_PER_PAGE < clauses.length;
      return con([`Clauses ${cur.page * CLAUSES_PER_PAGE + 1}-${cur.page * CLAUSES_PER_PAGE + page.length} of ${clauses.length}`],
        [...page.map((c, i) => `${i + 1} ${c.num}. ${short(c.heading, 26)}`), ...(more ? ["9 More"] : []), "0 Back"]);
    }
    case "clause": {
      const [bill, c] = await Promise.all([
        db.bill.findUniqueOrThrow({ where: { id: cur.billId } }),
        db.clause.findUniqueOrThrow({ where: { id: cur.clauseId }, include: { plainSummary: true } }),
      ]);
      const mine = ctx.user ? await db.clauseVote.findUnique({ where: { clauseId_userId: { clauseId: c.id, userId: ctx.user.id } } }) : null;
      const open = inputOpen(bill);
      const opts = [
        ...(open ? ["1 Support 2 Oppose 3 Unsure"] : []),
        "4 SMS full text 5 Next",
        "0 Back",
      ];
      const status = mine ? `Your vote: ${STANCE_LABEL[mine.stance as VoteStance]}` : open ? "" : "Voting closed.";
      const summary = approvedSummary(c);
      return con([`${c.num}. ${c.heading}`, ...(status ? [status] : []), summary ? `In short: ${summary}` : c.text], opts);
    }
    case "reason":
      return con([`${STANCE_LABEL[cur.stance]}. Why? Type a short reason for the drafters (optional). It is not shown publicly.`], ["0 Skip"]);
    case "consent":
      return con(["To vote we check your Ghana Card. We keep coded fingerprints of card and phone, your region and votes. Never sold."], ["1 I agree", "2 SMS full notice", "0 Back"]);
    case "card":
      return con(["Enter the 10 digits of your Ghana Card number (GHA-XXXXXXXXX-X)"], ["0 Back"]);
    case "alertConsent":
      return con(["Get an SMS when this bill moves in Parliament. We keep your number, encrypted, until you text STOP."], ["1 I agree", "0 Back"]);
    case "alerts": {
      const c = await contactFor(ctx.phone.hash);
      if (!c?.subscriptions.length) return con(["No SMS alerts. Open a bill and choose SMS alerts."], ["0 Back"]);
      return con(["Your alerts. Choose one to stop it."], [...c.subscriptions.slice(0, 6).map((s, i) => `${i + 1} ${short(s.bill.title, 30)}`), "0 Back"]);
    }
    case "region":
      return con([`Your region: ${ctx.user?.region || "not set"}`, "Used only in regional totals, never shown with your vote."], ["1 Change", "0 Back"]);
    case "regionPick": {
      const page = REGIONS.slice(cur.page * REGIONS_PER_PAGE, (cur.page + 1) * REGIONS_PER_PAGE);
      const more = (cur.page + 1) * REGIONS_PER_PAGE < REGIONS.length;
      return con([], [...page.map((r, i) => `${i + 1} ${r}`), ...(more ? ["9 More"] : []), "0 Back"]);
    }
    case "data":
      return con(["Your data"], ["1 Privacy notice by SMS", "2 SMS me what you hold", "3 Stop alerts, delete number", ...(ctx.user ? ["4 Delete my account"] : []), "0 Back"]);
    case "deleteConfirm":
      return con(["Delete your account? Votes are removed. Published proposals stay as by Former participant."], ["1 Yes, delete", "0 No"]);
  }
}
