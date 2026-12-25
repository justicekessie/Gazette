import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { publicName } from "@/lib/domain";
import { publicActivity, publicProfile } from "@/lib/activity";
import { currentUser } from "@/lib/auth";
import { ActivityHeatmap } from "@/components/ActivityHeatmap";
import s from "./people.module.css";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Contribution activity", robots: { index: false } };

/** Public contribution profile: the person's chosen public label and their daily activity, nothing else. */
export default async function Person({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ year?: string }> }) {
  const { id } = await params;
  const { year: y } = await searchParams;
  const person = await publicProfile(id);
  if (!person) notFound();
  const me = await currentUser();
  // The person can switch this page off (Act 843: objection to publication). Only they still see it.
  if (!person.profilePublic && me?.id !== person.id) notFound();
  const thisYear = new Date().getUTCFullYear();
  const firstYear = Math.min(thisYear, (person.verifiedAt ?? person.createdAt).getUTCFullYear());
  const years = Array.from({ length: thisYear - firstYear + 1 }, (_, i) => thisYear - i);
  const year = y && /^\d{4}$/.test(y) && years.includes(Number(y)) ? Number(y) : null;
  const activity = await publicActivity(person.id, year);
  return (
    <div className="page" style={{ maxWidth: 1040 }}>
      <div className="faint" style={{ fontSize: 12, fontWeight: 600 }}>CONTRIBUTION ACTIVITY</div>
      <h1 style={{ margin: "4px 0 2px" }}>{publicName(person)}{me?.id === person.id ? <span className="pill green" style={{ marginLeft: 10, verticalAlign: "middle" }}>You</span> : null}</h1>
      <p className="muted" style={{ marginTop: 0 }}>On Ghazette since {(person.verifiedAt ?? person.createdAt).toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" })}.
        {me?.id === person.id && (person.profilePublic
          ? <> This page is public. It shows the name you chose to be shown as and how many contributions you made each day. You can hide it in <Link href="/account">your account</Link>.</>
          : <> <b>This page is hidden.</b> Only you can see it. You can make it public again in <Link href="/account">your account</Link>.</>)}</p>
      <div className={s.layout}>
        <div className={s.main}>
          <ActivityHeatmap from={activity.from} to={activity.to} days={activity.days} />
        </div>
        <nav aria-label="Choose a year" className={s.years}>
          <Link className={`btn sm ${year === null ? "primary" : "ghost"}`} aria-current={year === null ? "page" : undefined} href={`/people/${person.id}`}>Last year</Link>
          {years.map((yr) => (
            <Link key={yr} className={`btn sm ${year === yr ? "primary" : "ghost"}`} aria-current={year === yr ? "page" : undefined} href={`/people/${person.id}?year=${yr}`}>{yr}</Link>
          ))}
        </nav>
      </div>
    </div>
  );
}
