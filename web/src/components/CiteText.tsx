import { constitutionCitations } from "@/lib/law-cite";

/** Text with its citations of the Constitution turned into links to the law library. */
export function CiteText({ text, inside = false, linkTo = "/law/constitution" }: { text: string; inside?: boolean; linkTo?: string | null }) {
  if (!linkTo) return <>{text}</>;
  const parts = constitutionCitations(text, { inside });
  if (parts.length === 1 && !parts[0].article) return <>{text}</>;
  return <>{parts.map((p, i) => p.article ? <a key={i} className="cite-link" href={`${inside ? "" : linkTo}#art_${p.article}`} title={`Article ${p.article} of the Constitution`}>{p.text}</a> : <span key={i}>{p.text}</span>)}</>;
}
