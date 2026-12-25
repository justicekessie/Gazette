"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { DocEditor, DocPreview } from "@/components/DocEditor";
import { useToast } from "@/components/Toaster";
import { recordRulingAction } from "@/app/desk-actions";

type Row = { id: string; date: string; title: string; body: string; tags: string[]; by: string; bill: { slug: string; title: string } | null };
const today = () => new Date().toISOString().slice(0, 10);

export function RulingDesk({ bills, recent, who }: { bills: { slug: string; title: string }[]; recent: Row[]; who: string }) {
  const router = useRouter(); const toast = useToast();
  const [pending, start] = useTransition();
  const [error, setError] = useState("");
  const [f, setF] = useState({ date: today(), title: "", billSlug: "", tags: "" });
  const [body, setBody] = useState("");
  const templates = [
    { name: "Ruling on a point of order", body: `# Ruling on a point of order\n\n## The point raised\nHon. [Member] rose on a point of order that [describe the point].\n\n## The rules that apply\nOrder [number] of the Standing Orders provides that [quote the rule].\n\n## Ruling\nHaving considered the point and the submissions of Members, I rule that [the ruling].\n\n## Reasons\n- [First reason]\n- [Second reason]\n\n${who}` },
    { name: "Opinion under Article 108", body: `# Opinion under Article 108 of the Constitution\n\n## The bill\n[Title of the bill], a private member's bill.\n\n## The question\nWhether the bill provides for the imposition of taxation or the alteration of taxation, or for the imposition of a charge on the Consolidated Fund or other public funds, or the alteration of any such charge.\n\n## Consideration\nThe Committee on Private Members' Bills advised that [its advice]. The Clerk's check of the pack found [its findings].\n\n## Opinion\nI am of the opinion that the bill [does / does not] provide for any of the matters in Article 108.\n\n${who}` },
    { name: "Ruling on admissibility", body: `# Ruling on the admissibility of a [motion / question / statement]\n\nThe [motion / question / statement] of Hon. [Member], titled "[title]", is [admitted / not admitted] because [reasons, citing the Standing Orders].\n\n${who}` },
  ];
  const save = () => start(async () => { setError(""); const r = await recordRulingAction({ ...f, body }); if (!r.ok) return setError(r.error); toast("Ruling recorded and published", "check"); setBody(""); setF({ ...f, title: "", tags: "" }); router.refresh(); });
  return (
    <div className="desk-grid main-side">
      <div className="desk-col">
        {error && <div className="err" role="alert">{error}</div>}
        <section className="panel">
          <h2 className="eyebrow">Record a ruling</h2>
          <div className="field cd-grid" style={{ marginTop: -6 }}>
            <div className="wide"><label htmlFor="r-t">Title</label><input id="r-t" type="text" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} placeholder="e.g. Admissibility of an amendment at the Consideration Stage" /></div>
            <div><label htmlFor="r-d">Date</label><input id="r-d" type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} /></div>
            <div><label htmlFor="r-b">Bill (optional)</label><select id="r-b" value={f.billSlug} onChange={(e) => setF({ ...f, billSlug: e.target.value })}><option value="">None</option>{bills.map((b) => <option key={b.slug} value={b.slug}>{b.title}</option>)}</select></div>
            <div className="wide"><label htmlFor="r-g">Topics, separated by commas</label><input id="r-g" type="text" value={f.tags} onChange={(e) => setF({ ...f, tags: e.target.value })} placeholder="Article 108, amendments, points of order" /></div>
          </div>
          <div style={{ marginTop: 12 }}><DocEditor title="Ruling" value={body} onChange={setBody} templates={templates} onSignOff={save} signLabel="Sign and publish the ruling" rows={16} /></div>
          {pending && <p className="panel-sub">Saving…</p>}
        </section>
      </div>
      <div className="desk-col">
        <section className="panel">
          <div className="panel-head"><h2 className="eyebrow">Recent rulings</h2><Link href="/rulings" className="panel-sub">Public register →</Link></div>
          {recent.length ? recent.map((r) => <details key={r.id} className="cs-row"><summary><b>{r.date}</b> · {r.title}</summary><DocPreview body={r.body} /></details>) : <p className="panel-sub">No rulings recorded yet.</p>}
        </section>
      </div>
    </div>
  );
}
