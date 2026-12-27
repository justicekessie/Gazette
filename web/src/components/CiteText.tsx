import { lawCitations } from "@/lib/law-cite";

/**
 * Text with its citations of the Constitution and of Acts in the law library turned into links.
 * `linkTo` is the Constitution's page (null when it is not published); `acts` maps published Acts' numbers to slugs.
 */
export function CiteText({ text, inside = false, linkTo = "/law/constitution", acts }: { text: string; inside?: boolean; linkTo?: string | null; acts?: Record<string, string> }) {
  const parts = lawCitations(text, { inside, constitution: linkTo, acts });
  if (parts.length === 1 && !parts[0].href) return <>{text}</>;
  return <>{parts.map((p, i) => p.href ? <a key={i} className="cite-link" href={p.href} title={p.title}>{p.text}</a> : <span key={i}>{p.text}</span>)}</>;
}
