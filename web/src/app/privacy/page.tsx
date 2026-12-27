import Link from "next/link";
import { currentUser } from "@/lib/auth";
import { DataRequestForm } from "./DataRequestForm";
import type { Metadata } from "next";
import { PRIVACY_NOTICE_VERSION } from "@/lib/privacy";

export const metadata: Metadata = { title: "Privacy notice" };

/**
 * Privacy notice under the Data Protection Act, 2012 (Act 843). The operator's details come from the
 * environment so a deployment can fill them in without a code change. Have it reviewed by counsel and
 * registered with the Data Protection Commission before a public launch.
 */
const RETENTION = [
  ["30 minutes", "Your progress in a USSD menu"],
  ["1 day", "Sign-in attempts"],
  ["7 days", "An email address that is never confirmed"],
  ["1 week", "Each email we send, and a text you asked for after it is sent"],
  ["Until you stop", "Your number for SMS alerts, until you text STOP or delete your data"],
  ["Until you delete your account", "Your account data and clause votes"],
  ["Stay on the record", "Proposals and replies already published on a bill, shown as by “Former participant” after you delete your account"],
] as const;

const TOC = [["who", "Who is responsible"], ["collect", "What we collect"], ["why", "Why we use it"], ["public", "What is public"], ["processors", "Who else processes it"], ["retention", "How long we keep it"], ["rights", "Your rights"], ["security", "Security"]] as const;

export default async function Privacy() {
  const controller = process.env.PRIVACY_CONTROLLER_NAME || "the operator of this Ghazette service";
  const contact = process.env.PRIVACY_CONTACT_EMAIL;
  const dpc = process.env.DPC_REGISTRATION_NUMBER;
  return (
    <div className="howto privacy">
      <header className="ideas-head">
        <div>
          <div className="kicker">Privacy notice · version {PRIVACY_NOTICE_VERSION}</div>
          <h1>How Ghazette handles your personal data</h1>
          <p className="dek">Ghazette lets people in Ghana read bills and take part in making them. This notice explains what we collect, why, and the rights you have under the Data Protection Act, 2012 (Act 843). We ask you to agree to it when you create an account, and again if it changes.</p>
        </div>
      </header>
      <div className="pv-grid">
        <nav className="pv-toc" aria-label="Contents">
          <h2 className="eyebrow">Contents</h2>
          <ol>{TOC.map(([id, t]) => <li key={id}><a href={`#${id}`}>{t}</a></li>)}</ol>
        </nav>
        <div className="pv-body">
          <section className="pv-short" aria-label="In short">
            <h2 className="eyebrow">In short</h2>
            <ul>
              <li>We never keep your Ghana Card number or phone number in plain form: only coded fingerprints, or encrypted where we must contact you.</li>
              <li>Your clause votes are never shown next to your name.</li>
              <li>We do not sell your data or use it for marketing.</li>
              <li>You can download everything we hold, or delete your account, from <Link href="/account">your account</Link>.</li>
            </ul>
          </section>
      <section id="who" className="pv-sec">
        <h2>Who is responsible</h2>
      <p>The data controller is {controller}.{dpc ? ` Registered with the Data Protection Commission, number ${dpc}.` : " Registration with the Data Protection Commission will be shown here."}
        {contact ? <> Contact us about your data at <a href={`mailto:${contact}`}>{contact}</a>.</> : " A contact address for data protection questions will be shown here."}
        {" "}You can also complain to the Data Protection Commission of Ghana.</p>

      </section>
      <section id="collect" className="pv-sec">
        <h2>What we collect</h2>
        <h3 className="eyebrow">Your account</h3>
        <ul className="pv-cards">
          <li><b>Password registration.</b> We store your name and region, an encrypted registration record containing your names, birth date, constituency, email and phone, a salted password hash and an optional keyed fingerprint of your NIA number. These details are self-reported. Your registration record is deleted when you close your account.</li>
          <li><b>When identity checks are enabled.</b> Your Ghana Card number and mobile number are checked with the National Identification Authority and used to send a one-time code. We keep only coded fingerprints (keyed hashes) of the two numbers, never the numbers themselves and never a card image. They let us make sure each person has one account.</li>
          <li><b>Name and region</b> you give us, or that the identity check returns. A name returned by the check replaces the one you gave. Your name is shown only if you choose to show it; by default you appear as “Participant · your region”. You can change the region you take part from in your account, at most once every 90 days.</li>
          <li><b>Official capacities</b> you hold, such as being an MP or representing an organisation, once verified.</li>
          <li><b>If you turn on email notifications:</b> your email address, kept <b>encrypted</b>, and which notifications you want and how often. We use it only to send those notifications (and the link to confirm the address), never for marketing. It is deleted when you unsubscribe from any email, remove it in your account, or delete your account; an address that is never confirmed is deleted after 7 days. Each email we send is kept for a week, then deleted.</li>
        </ul>
        <h3 className="eyebrow">What you do on Ghazette</h3>
        <ul className="pv-cards">
          <li><b>What you contribute:</b> proposals, replies, endorsements and upvotes, bill ideas, change requests, reports, appeals and the bills you follow.</li>
          <li><b>Clause votes:</b> whether you support, oppose or are unsure about a clause, any short reason you add, and whether you voted on the web, by USSD or by SMS.</li>
          <li><b>Clause votes</b> and any reason you give with them, whether on the website or by USSD.</li>
          <li><b>Records of actions</b> in our audit log, such as when you verified your account or changed your privacy settings.</li>
        </ul>
        <h3 className="eyebrow">Phone, USSD and SMS</h3>
        <ul className="pv-cards">
          <li><b>If you use Ghazette by USSD or SMS:</b> the mobile network tells us your number. We look you up by its coded fingerprint only. If you ask for SMS alerts on a bill, we keep your number <b>encrypted</b>, only to send those alerts, until you text STOP or delete your data. A text you ask for (a clause, a summary, this notice) keeps your number encrypted until it is sent and for a week afterwards, then it is deleted. Menu progress in a USSD session is deleted after 30 minutes.</li>
        </ul>
        <h3 className="eyebrow">Features you turn on</h3>
        <ul className="pv-cards">
          <li><b>Two-factor sign-in,</b> if you turn it on (it is required for officials, MPs and office holders): the key your authenticator app shares with us, kept <b>encrypted</b>, and your recovery codes, kept only as coded fingerprints. Both are deleted if you turn it off or delete your account.</li>
          <li><b>WhatsApp alerts.</b> If you opt in, we encrypt your registered phone number and share it and notification counts with Meta. Turn alerts off in Account to erase the saved number.</li>
          <li><b>Bill guide.</b> When you use AI, OpenAI receives your question or proposal reason and public bill excerpts. Do not include personal details. Topic preferences are stored in this browser until cleared. Audio uses your device’s speech provider.</li>
          <li>A <b>sign-in cookie</b> that keeps you signed in. We use no advertising or tracking cookies.</li>
        </ul>
      </section>

      <section id="why" className="pv-sec">
        <h2>Why we use it</h2>
      <p>To verify that each person whose votes and support we count is a unique, real person; to show and route your contributions to Parliament’s committees and the Office of the Clerk; to tell you about bills you follow; to keep the platform free of abuse; and to keep an accurate, tamper-evident record of official actions on bills. We process your data on the basis of your consent and to carry out this public participation service. We do not sell your data or use it for marketing.</p>

      </section>
      <section id="public" className="pv-sec">
        <h2>What is public</h2>
        <div className="pv-split" aria-label="Public and private at a glance">
          <div><h3 className="eyebrow">Public</h3><ul>
            <li>Proposals and replies you publish, under the public name you chose</li>
            <li>Vote totals per clause, once at least 10 people have voted</li>
            <li>Your daily contribution counts, unless you hide them</li>
            <li>Official actions by the Clerk, the Speaker and office holders</li>
          </ul></div>
          <div><h3 className="eyebrow">Never public</h3><ul>
            <li>How you voted on any clause</li>
            <li>The reasons you give with a vote (never published; see below for who reads them, without your name)</li>
            <li>Your Ghana Card number, phone number and email</li>
            <li>Your name, unless you choose to show it</li>
          </ul></div>
        </div>
      <p><b>Clause votes are never shown next to your name.</b> We publish only totals: support, oppose and unsure for each clause, overall and by region. A clause’s split is shown only once at least 10 people have voted on it, and a region’s only when at least 10 people there voted; smaller regions are combined, so no one’s vote can be picked out. Reasons you give with a vote are not published or quoted; the people drafting the bill, the Clerk’s office, House leadership and Members of Parliament can read them, without your name or region. They are also counted, without your name, in the themes that summarise what people said about a clause. Results are the opinion of people who chose to take part, not a poll. Individual votes are not written to the permanent audit log, so deleting your account removes them completely.</p>
      <p>Published proposals and replies appear on the bill with the public name you chose. Your contribution activity page shows how many contributions you made each day, under that name; you can hide it at any time. Official actions taken by the Clerk, the Speaker and other office holders are public on the <Link href="/record">official record</Link>.</p>

      </section>
      <section id="processors" className="pv-sec">
        <h2>Who else processes it</h2>
      <p>Our hosting and database providers store the data for us, and may store it outside Ghana under their data processing terms. The National Identification Authority checks your card, and an SMS and USSD provider (such as Africa’s Talking) runs the USSD menus and delivers sign-in codes and the texts you ask for, and so sees your number and what you type in the menus. If you turn on email notifications, an email delivery service (such as Resend or Brevo) sends them, and so sees your address and the emails’ contents. When you run an automatic check on proposed clause text, that text (not your identity) is sent to an AI service. To group public input on a clause into main themes, the text of published proposals and replies and of reasons given with votes (never your name, region or account) is sent to an AI service; published themes show counts of 10 or more people and quote only published proposals and replies, without names. We share data with public authorities only where the law requires it.</p>

      </section>
      <section id="retention" className="pv-sec">
        <h2>How long we keep it</h2>
        <ol className="pv-time" aria-label="Retention at a glance">
          {RETENTION.map(([t, w]) => <li key={w}><b>{t}</b><span>{w}</span></li>)}
        </ol>
      <p>Sign-in attempts are deleted after a day and expired sessions are removed daily. Your account data is kept until you delete your account. When you do, we remove your personal data, including your clause votes; proposals and replies already published on a bill stay on the legislative record but are shown as by “Former participant” and can no longer be linked to you. Proposals that were never published are deleted. The audit log keeps a record that an account was deleted, without your personal details.</p>

      </section>
      <section id="rights" className="pv-sec">
        <h2>Your rights</h2>
        <ul className="pv-cards rights">
        <li><b>Access:</b> download everything we hold about you from <Link href="/account">your account</Link>.</li>
        <li><b>Correction:</b> change how you appear in your account, or ask us to correct anything else.</li>
        <li><b>Objection:</b> hide your public activity page at any time, and unsubscribe from emails with one click from any email.</li>
        <li><b>Deletion:</b> delete your account yourself from <Link href="/account">your account</Link>. Accounts that hold a public office are closed by an administrator so that official acts stay attributable.</li>
        <li><b>By phone:</b> text STOP to end SMS alerts and delete your number, DATA to see what we hold, PRIVACY for this notice. The USSD menu’s “My data & privacy” also lets you delete your account.</li>
        <li><b>Withdrawing consent:</b> you can stop at any time by deleting your account. This does not affect what was lawfully done before.</li>
      </ul>
        <DataRequestForm signedIn={!!(await currentUser())} />

      </section>
      <section id="security" className="pv-sec">
        <h2>Security</h2>
      <p>Data is encrypted in transit. Identifiers are stored as keyed hashes. Official actions are written to an append-only audit log in which each entry is chained to the one before it, so any later change can be detected.</p>
      </section>
        </div>
      </div>
    </div>
  );
}
