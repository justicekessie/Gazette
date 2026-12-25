import Link from "next/link";
import type { Metadata } from "next";
import { phoneChannelsEnabled, smsNumber, ussdCode } from "@/lib/channels/gateway";
import { homeBills, platformStats } from "@/lib/queries";
import { fingerprint } from "@/lib/fingerprint";
import { GAZETTE_NOTICE_DAYS } from "@/lib/domain";
import { fmtNum } from "@/lib/text";
import { Fingerprint } from "@/components/viz";

export const metadata: Metadata = { title: "How it works" };
export const dynamic = "force-dynamic";

const HOUSE = [
  ["Gazetted", "The bill is published in the Gazette and appears here, clause by clause, as version 1.0."],
  ["Public input", `At least ${GAZETTE_NOTICE_DAYS} clear days before first reading. Read, vote on clauses and propose changes.`],
  ["First reading", "The bill is read in the House and the Speaker refers it to a committee."],
  ["Committee", "Proposals are grouped into themes. Appointed drafters turn them into change requests."],
  ["Report laid", "The committee decides each change request with a public reason and reports to the House."],
  ["Second reading", "The House debates the bill’s principles."],
  ["Consideration", "The House votes on the text clause by clause, with the committee’s amendments."],
  ["Third reading", "The final text is approved."],
  ["Passed and assent", "The Act is published with its full history: every version, decision and reason."],
] as const;

const DRAFT = [
  ["Drafting", "An MP writes a private member’s bill, alone or from a citizen’s bill idea, and invites co-sponsors."],
  ["Public consultation", "The sponsors may open the draft to citizens before it goes anywhere."],
  ["Readiness check", "Memorandum, financial implications and a consultation report are prepared."],
  ["Gazettement request", "The Clerk checks the pack; the Speaker approves, returns or declines it. If approved, it is gazetted and joins the path above."],
] as const;

const ROLES = [
  ["Citizen", "Reads, proposes and replies with an account. Votes on clauses and supports proposals once verified with a Ghana Card.", "Change the text directly."],
  ["Organisation", "A verified CSO, union or professional body. Proposes and supports under its own name.", "Vote twice: one verified identity, one vote."],
  ["Drafter", "Appointed per bill by leadership. Turns citizen proposals into change requests.", "Decide its own change requests."],
  ["Committee chair", "Decides change requests on bills before the committee, each with a public reason. The Clerk can record the committee’s decision.", "Hide a decision or its reason."],
  ["Clerk’s Office", "Brings gazetted bills in, records each step in the House and verifies MPs and office holders.", "Edit what citizens wrote."],
  ["Moderator", "Publishes, sends back or removes proposals that break the rules, always with a reason that can be appealed.", "Edit a proposal, or remove criticism of a bill or of officials."],
  ["House leadership", "Plans the business statement and Order Paper from the public record.", "Schedule business: the Business Committee does that."],
  ["Speaker", "Approves gazettement of members’ bills, certifies urgency and refers bills to committees.", "Draft, edit or moderate."],
] as const;

export default async function How() {
  const code = phoneChannelsEnabled() ? ussdCode() : null;
  const sms = smsNumber();
  const [stats, bills] = await Promise.all([platformStats(), homeBills()]);
  const sample = [...bills].sort((a, b) => b.participants - a.participants)[0];
  const fp = sample ? await fingerprint(sample.id) : [];
  return (
    <div className="howto">
      <header className="ideas-head">
        <div>
          <div className="kicker">How it works</div>
          <h1>Open to every citizen. Orderly enough for Parliament.</h1>
          <p className="dek">Anyone can read a bill and say what should change. Only people appointed to a bill can turn those proposals into new wording, and only the committee handling it can accept them, always with a public reason. The final say stays with the House.</p>
        </div>
        <dl className="figures">
          <div><dt>bills on Ghazette</dt><dd>{stats.bills}</dd></div>
          <div><dt>registered people</dt><dd>{fmtNum(stats.users)}</dd></div>
          <div><dt>proposals answered</dt><dd>{stats.answeredPct}%</dd></div>
        </dl>
      </header>

      <section className="how-sec">
        <div className="how-sec-head"><span className="how-n">1</span><h2>The path of a bill</h2><p>Every bill before Parliament follows the House’s own stages. Ghazette shows where each one is and what you can still do.</p></div>
        <ol className="path">
          {HOUSE.map(([t, d], i) => (
            <li key={t} className={i === 1 ? "you" : ""}><b>{t}</b><span>{d}</span>{i === 1 && <em>Your say counts most here</em>}</li>
          ))}
        </ol>
        <div className="path-b">
          <h3 className="eyebrow">Before that: members’ drafts</h3>
          <ol className="path small">
            {DRAFT.map(([t, d]) => <li key={t}><b>{t}</b><span>{d}</span></li>)}
          </ol>
          <p className="panel-sub">A draft is not a bill and has no legal effect until it is gazetted. Anyone can suggest one on <Link href="/ideas">Bill ideas</Link>.</p>
        </div>
      </section>

      <section className="how-sec">
        <div className="how-sec-head"><span className="how-n">2</span><h2>What you can do</h2><p>Reading needs nothing. Taking part needs an account, and voting needs a verified Ghana Card, so every voice is one real person.</p></div>
        <div className="how-cols">
          <div><h3>Read</h3><p>Every bill, clause by clause, with plain-language summaries checked before they are published. See <Link href={sample ? `/bills/${sample.slug}/for-me` : "/"}>what a bill means for you</Link>, or <Link href="/compare">compare</Link> versions and existing law.</p></div>
          <div><h3>Have your say</h3><p>Vote support, oppose or unsure on each clause. Propose to keep, amend, delete or insert a clause, or support someone’s proposal instead of repeating it.</p></div>
          <div><h3>Follow it through</h3><p>Every proposal gets a public answer and a status. Follow a bill to hear when it moves, by notification, email{code ? ", SMS" : ""} or WhatsApp where available.</p></div>
        </div>
      </section>

      <section className="how-sec">
        <div className="how-sec-head"><span className="how-n">3</span><h2>From your proposal to the law</h2><p>Like a well-run software project: anyone can raise an issue, few can edit, and every change is reviewed in the open.</p></div>
        <ol className="chain">
          <li><b>Your proposal</b><span>Public, with its supporters.</span></li>
          <li><b>Change request</b><span>An appointed drafter writes new wording and links the proposals it answers.</span></li>
          <li><b>Checks</b><span>AI and rule checks look for contradictions with the bill and existing law. They advise; people decide.</span></li>
          <li><b>Committee decision</b><span>Adopted, adopted with edits, or not adopted, with a public reason every supporter sees.</span></li>
          <li><b>New version</b><span>Each accepted change makes a numbered version, chained to the last so no one can rewrite history.</span></li>
          <li className="end"><b>The House votes</b><span>At the Consideration Stage, on the committee’s recommended text.</span></li>
        </ol>
      </section>

      <section className="how-sec">
        <div className="how-sec-head"><span className="how-n">4</span><h2>Reading a bill at a glance</h2><p>Each bill is drawn as a clause fingerprint: one bar per clause.</p></div>
        <div className="fp-explain">
          {fp.length > 0 && sample && (
            <figure>
              <Fingerprint bars={fp} height={110} counts axis href={(k) => `/bills/${sample.slug}?clause=${k}`} />
              <figcaption>{sample.title}, today.</figcaption>
            </figure>
          )}
          <dl className="fp-key">
            <div><dt>Height</dt><dd>How many verified people took part on that clause: votes and proposals.</dd></div>
            <div><dt><i className="fp-settled" />Grey</dt><dd>Settled: no open proposal or change.</dd></div>
            <div><dt><i className="fp-debated" />Gold</dt><dd>Being debated: proposals or a change request are open.</dd></div>
            <div><dt><i className="fp-amended" />Green</dt><dd>Amended since it was gazetted.</dd></div>
            <div><dt><i className="fp-conflict" />Red</dt><dd>May conflict: competing changes, or a check found a contradiction.</dd></div>
          </dl>
        </div>
      </section>

      <section className="how-sec">
        <div className="how-sec-head"><span className="how-n">5</span><h2>Who decides what</h2><p>Each role can do some things and, as importantly, cannot do others.</p></div>
        <div className="t-wrap">
          <table className="dt roles-t">
            <thead><tr><th style={{ width: "18%" }}>Role</th><th>Can</th><th style={{ width: "30%" }}>Cannot</th></tr></thead>
            <tbody>{ROLES.map(([r, can, cannot]) => <tr key={r}><td className="serif">{r}</td><td>{can}</td><td className="muted">{cannot}</td></tr>)}</tbody>
          </table>
        </div>
      </section>

      <section className={`how-sec how-last ${code ? "" : "solo"}`}>
        <div className="safeguards">
          <h2>Safeguards</h2>
          <ul>
            <li><b>One person, one voice.</b> Votes and support count only from people verified with a Ghana Card. We keep a coded fingerprint of the card number, never the number itself.</li>
            <li><b>Nobody edits what you wrote.</b> Moderators publish, send back or remove, always with a reason you can appeal. <Link href="/transparency">Monthly transparency report</Link>.</li>
            <li><b>A record that cannot be quietly changed.</b> Versions and official actions are hash-chained: altering any entry breaks the chain. <Link href="/record">The official record</Link>.</li>
            <li><b>Your data, under the Data Protection Act, 2012 (Act 843).</b> <Link href="/privacy">Privacy notice</Link>.</li>
          </ul>
        </div>
        {code && (
          <aside className="panel dark phone">
            <h2 className="eyebrow">No smartphone?</h2>
            <p className="phone-code">Dial <b>{code}</b></p>
            <p>From any phone, on any network: read the bills in plain language, vote on each clause, and get an SMS when a bill moves.{sms ? ` Text STOP to ${sms} to end alerts.` : " Reply STOP to any alert to end them."}</p>
          </aside>
        )}
      </section>

      <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
        <Link className="btn primary" href="/">Browse bills</Link>
        <Link className="btn" href="/ideas">Suggest a law</Link>
        <Link className="btn" href="/signup">Create an account</Link>
      </div>
    </div>
  );
}
