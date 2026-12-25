import Link from "next/link";
import type { Metadata } from "next";
import { Icon } from "@/components/Icon";
import { phoneChannelsEnabled, smsNumber, ussdCode } from "@/lib/channels/gateway";

export const metadata: Metadata = { title: "How it works" };

export const dynamic = "force-dynamic";

export default function How() {
  const code = phoneChannelsEnabled() ? ussdCode() : null;
  const sms = smsNumber();
  return (
    <div className="how">
      <div className="faint" style={{ fontSize: 12, fontWeight: 600 }}>HOW IT WORKS</div>
      <h1>Open to every citizen. Orderly enough for Parliament.</h1>
      <p className="muted" style={{ fontSize: 16, maxWidth: 760 }}>Ghazette works like modern software collaboration: anyone can raise an issue, only appointed contributors can propose edits to the text, and only the committee handling the bill can accept them. The final say stays with the House at the Consideration Stage.</p>
      <div className="flow">
        {[["Gazetted", "Published before first reading"], ["Public input", "Participants propose and support"], ["Committee", "Themes grouped and briefed"], ["Drafting", "Appointed contributors open change requests"], ["Merge review", "Clerk’s panel decides, with reasons"], ["Consideration", "House votes on the recommended text"], ["Passed & assent", "Published with full history"]].map(([h, p]) => (
          <div key={h}><b>{h}</b><span className="muted">{p}</span></div>
        ))}
      </div>
      <div className="lanes">
        <div className="card lane"><span className="pill green">Public lane · everyone</span><h3>Read, propose, support</h3><ul>
          <li>Create an account with your email and password</li><li>Verify with your Ghana Card to vote and support</li><li>Propose to keep, amend, delete or insert any clause</li><li>Support existing proposals once verified, instead of duplicating them</li><li>Every proposal gets a public answer and a status</li><li>Plain-language summaries of every clause</li></ul></div>
        <div className="card lane"><span className="pill violet">Drafting lane · appointed</span><h3>Draft, review, merge</h3><ul>
          <li>MPs, CSOs and experts appointed for a specific bill</li><li>Edit clauses and link the citizen proposals you answer</li><li>AI checks for contradictions with the Bill and other law</li><li>The committee chair, or the Clerk on the committee’s decision, accepts, edits or rejects</li><li>Every merge creates a new, hash-chained public version</li></ul></div>
      </div>
      {code && (
        <div className="card" style={{ padding: 16, marginTop: 20 }}>
          <h3 style={{ marginTop: 0 }}>No smartphone? Dial {code}</h3>
          <p className="muted" style={{ margin: 0 }}>From any phone, on any network: read the bills before Parliament in plain language, vote support, oppose or unsure on each clause, and get an SMS when a bill moves.{sms ? ` Text STOP to ${sms} to end alerts.` : " Reply STOP to any alert to end them."}</p>
        </div>
      )}
      <h2 style={{ fontSize: 16, margin: "24px 0 10px" }}>Roles</h2>
      <div className="roles">
        {[["Citizen", "Reads, proposes and replies with an account. Votes and supports once verified with a Ghana Card."], ["Organisation", "Verified CSO, union or professional body."], ["Drafter", "Appointed per bill by leadership. Opens change requests."], ["Committee member", "Drafter rights on committee bills."], ["Committee chair", "Decides amendments to bills before the committee, with public reasons. The Clerk can record the committee’s decision."], ["House leadership", "Plans business for the Order Paper and follows the caucus’s drafts."], ["Speaker", "Approves gazettement, certifies urgency, refers bills. Not an editor."]].map(([h, p]) => (
          <div key={h} className="card"><h4>{h}</h4><p>{p}</p></div>
        ))}
      </div>
      <div className="row" style={{ marginTop: 28 }}><Link className="btn primary" href="/"><Icon name="book" size={15} /> Browse bills</Link></div>
    </div>
  );
}
