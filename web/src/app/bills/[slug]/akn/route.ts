import { db } from "@/lib/db";

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" })[c]!);

/** Akoma Ntoso (OASIS LegalDocML) export of the current version of a bill. */
export async function GET(_req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const bill = await db.bill.findUnique({ where: { slug }, include: { clauses: { orderBy: { order: "asc" } } } });
  if (!bill || bill.track !== "gazetted") return new Response("Not found", { status: 404 });
  const parts = [...new Set(bill.clauses.map((c) => c.part))];
  const body = parts.map((p, pi) => {
    const sections = bill.clauses.filter((c) => c.part === p).map((c) => {
      const subs = c.text.split(/(?=\(\d+\)\s)/).map((s) => s.trim()).filter(Boolean);
      const content = subs.length > 1
        ? subs.map((s, i) => `        <subsection eId="sec_${c.num}__subsec_${i + 1}"><num>(${i + 1})</num><content><p>${esc(s.replace(/^\(\d+\)\s*/, ""))}</p></content></subsection>`).join("\n")
        : `        <content><p>${esc(c.text)}</p></content>`;
      return `      <section eId="sec_${c.num}"><num>${c.num}.</num><heading>${esc(c.heading)}</heading>\n${content}\n      </section>`;
    }).join("\n");
    return `    <part eId="part_${pi + 1}"><heading>${esc(p)}</heading>\n${sections}\n    </part>`;
  }).join("\n");
  const date = (bill.gazettedAt ?? bill.createdAt).toISOString().slice(0, 10);
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<akomaNtoso xmlns="http://docs.oasis-open.org/legaldocml/ns/akn/3.0">
  <bill name="${esc(bill.slug)}">
    <meta>
      <identification source="#gazette">
        <FRBRWork><FRBRthis value="/akn/gh/bill/${date}/${esc(bill.slug)}/main"/><FRBRuri value="/akn/gh/bill/${date}/${esc(bill.slug)}"/><FRBRdate date="${date}" name="gazetted"/><FRBRauthor href="#parliament"/><FRBRcountry value="gh"/></FRBRWork>
        <FRBRExpression><FRBRthis value="/akn/gh/bill/${date}/${esc(bill.slug)}/eng@v${bill.currentVersion}/main"/><FRBRuri value="/akn/gh/bill/${date}/${esc(bill.slug)}/eng@v${bill.currentVersion}"/><FRBRdate date="${new Date().toISOString().slice(0, 10)}" name="version"/><FRBRauthor href="#gazette"/><FRBRlanguage language="eng"/></FRBRExpression>
        <FRBRManifestation><FRBRthis value="/akn/gh/bill/${date}/${esc(bill.slug)}/eng@v${bill.currentVersion}/main.xml"/><FRBRuri value="/akn/gh/bill/${date}/${esc(bill.slug)}/eng@v${bill.currentVersion}.akn"/><FRBRdate date="${new Date().toISOString().slice(0, 10)}" name="generated"/><FRBRauthor href="#gazette"/></FRBRManifestation>
      </identification>
    </meta>
    <preface><longTitle><p>${esc(bill.title)}. ${esc(bill.summary)}</p></longTitle></preface>
    <body>
${body}
    </body>
  </bill>
</akomaNtoso>
`;
  return new Response(xml, { headers: { "Content-Type": "application/xml; charset=utf-8", "Content-Disposition": `attachment; filename="${bill.slug}-v${bill.currentVersion}.akn.xml"` } });
}
