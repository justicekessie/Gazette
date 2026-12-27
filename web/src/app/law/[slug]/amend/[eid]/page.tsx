import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { currentUser } from "@/lib/auth";
import { canFileBillIdea, canStartDraft } from "@/lib/permissions";
import { canKeepLibrary, lawText } from "@/lib/services/law";
import { editableDrafts } from "@/lib/services/drafts";
import { AmendStudio } from "./AmendStudio";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Amend the law" };

export default async function AmendPage({ params, searchParams }: { params: Promise<{ slug: string; eid: string }>; searchParams: Promise<{ preview?: string }> }) {
  const [{ slug, eid }, sp, user] = await Promise.all([params, searchParams, currentUser()]);
  const preview = canKeepLibrary(user) && sp.preview === "1";
  const law = await lawText(slug, { preview });
  if (!law) notFound();
  const p = law.provisions.find((x) => x.eid === eid);
  if (!p || !["article", "section"].includes(p.kind) || p.parent === "sch") notFound();
  const [mp, drafts] = user ? await Promise.all([canStartDraft(user), editableDrafts(user)]) : [false, []];
  const isConst = law.work.kind === "constitution";
  const unit = isConst ? "Article" : "Section";
  return (
    <div className="am-law">
      <header className="lw-head">
        <div>
          <div className="kicker"><Link href="/law">Law library</Link> · <Link href={`/law/${slug}${preview ? "?preview=1" : ""}#${eid}`}>{law.work.citation}</Link> · Amend</div>
          <h1>Amend {unit.toLowerCase()} {p.num}: <span className="am-law-h">{p.heading?.toLowerCase().replace(/^./, (c) => c.toUpperCase())}</span></h1>
          <p className="dek">Say what should change. Ghazette drafts the amending clause in the usual form and shows the {unit.toLowerCase()} as it would read. {mp ? "Put it in one of your draft bills, or start an amending bill." : "Send it to MPs as a bill idea."}</p>
        </div>
      </header>
      {isConst && (
        <p className="am-law-warn">The Constitution is amended only by the procedure in Chapter 25: <a href="/law/constitution#art_289">article 289</a>, and for entrenched provisions <a href="/law/constitution#art_290">article 290</a>, which needs a referendum, or <a href="/law/constitution#art_291">article 291</a> for other provisions. Check which applies before going further.</p>
      )}
      <AmendStudio
        slug={slug} preview={preview}
        work={{ kind: law.work.kind, title: law.work.title, citation: law.work.citation }}
        provision={{ kind: p.kind, num: p.num, heading: p.heading, blocks: p.blocks }}
        who={!user ? "guest" : mp ? "mp" : canFileBillIdea(user) ? "citizen" : "official"}
        drafts={drafts}
      />
    </div>
  );
}
