import { beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "@/lib/db";
import { compareVersions, foundInSource } from "@/lib/import/types";
import { extractText } from "@/lib/import/extract";
import { parseUpload } from "@/lib/import/parse";
import { importBillVersion, importDraftBill } from "@/lib/services/imports";
import { verifyAffiliation } from "@/lib/services/clerk";
import { verifyChain } from "@/lib/services/versions";
import { bill, reset, user } from "./fixtures";

const ai = vi.hoisted(() => ({ configured: false, result: null as unknown }));
vi.mock("@/lib/ai/openai", async (orig) => {
  const real = await orig<typeof import("@/lib/ai/openai")>();
  return { ...real, openaiConfigured: () => ai.configured, structureWithOpenAI: vi.fn(async () => { if (!ai.result) throw new Error("down"); return ai.result; }) };
});

beforeEach(async () => { await reset(); ai.configured = false; ai.result = null; });

const enc = (s: string) => new TextEncoder().encode(s);

/** A one-page PDF with a single line of text. */
function pdf(text: string) {
  const stream = `BT /F1 12 Tf 72 720 Td (${text}) Tj ET`;
  const objs = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  let out = "%PDF-1.4\n";
  const offs: number[] = [];
  objs.forEach((o, i) => { offs.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offs.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}`;
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return enc(out);
}

async function mp() {
  const clerk = await user("clerk");
  const hon = await user("citizen", { fullName: "Hon. Sample" });
  await verifyAffiliation(clerk, { userId: hon.id, kind: "mp", detail: "Sample North", extra: "minority" });
  return db.user.findUniqueOrThrow({ where: { id: hon.id } });
}

const BILL_TXT = `PUBLIC DATA ACCESS BILL, 2026
PART I — Access
Duty to publish
1. (1) A public institution shall publish datasets within sixty days. (2) Datasets shall be published in an open, machine-readable format.
Fees
2. A public institution may charge a reasonable fee for access to a dataset published under section 1.
Requests
3. A person may request a dataset and the institution shall respond within thirty days of receipt of the request.
Appeals
4. A person refused a dataset may appeal to the Commission within fourteen days.`;

describe("comparing versions", () => {
  const old = [
    { part: "Part I", heading: "Duty to publish", text: "A public institution shall publish datasets." },
    { part: "Part I", heading: "Fees", text: "No fee shall be charged." },
    { part: "Part I", heading: "Offences", text: "A person who destroys a dataset commits an offence." },
  ];
  it("pairs clauses by heading and reports changes, additions and removals", () => {
    const c = compareVersions(old, [
      { part: "Part I", heading: "Duty to publish", text: "A public institution shall publish datasets." },
      { part: "Part I", heading: "Fees", text: "A reasonable fee may be charged." },
      { part: "Part II", heading: "Appeals", text: "A person may appeal to the Commission." },
    ]);
    expect([c.same, c.changed, c.added, c.removed]).toEqual([1, 1, 1, 1]);
    expect(c.pairs.find((p) => p.status === "removed")?.from).toBe(2);
  });
  it("pairs a renamed clause by its text", () => {
    const c = compareVersions(old, [{ part: "Part I", heading: "Publication duty", text: "A public institution shall publish datasets." }]);
    expect(c.pairs[0]).toMatchObject({ from: 0, status: "changed" });
  });
});

describe("word-for-word check", () => {
  it("ignores spacing, punctuation and line breaks but catches altered words", () => {
    const src = "1. (1) A public institu-\ntion shall publish\n datasets within sixty days.";
    expect(foundInSource("(1) A public institution shall publish datasets within sixty days.", src.replace("-\n", ""))).toBe(true);
    expect(foundInSource("(1) A public institution shall publish datasets within ninety days.", src)).toBe(false);
  });
});

describe("reading files", () => {
  it("reads text, markdown and PDF, and refuses other types", async () => {
    expect((await extractText("bill.txt", enc("﻿Hello"))).text).toBe("Hello");
    expect((await extractText("bill.md", enc("# Bill"))).kind).toBe("markdown");
    const p = await extractText("bill.pdf", pdf("1. A public institution shall publish datasets."));
    expect(p.kind).toBe("pdf");
    expect(p.text).toContain("A public institution shall publish datasets.");
    await expect(extractText("bill.doc", enc("x"))).rejects.toThrow(/\.docx/);
    await expect(extractText("bill.pdf", enc("not a pdf"))).rejects.toThrow(/not a valid PDF/);
    await expect(extractText("bill.txt", new Uint8Array())).rejects.toThrow(/empty/);
  });
});

describe("parsing an upload", () => {
  it("only lets the Clerk and verified MPs import", async () => {
    await expect(parseUpload(await user(), { name: "b.txt", bytes: enc(BILL_TXT) })).rejects.toThrow(/Only the Clerk and verified MPs/);
  });

  it("falls back to rules without a key, and spots an existing bill as a match", async () => {
    const b = await bill();
    const r = await parseUpload(await user("clerk"), { name: "b.txt", bytes: enc(BILL_TXT) });
    expect(r.engine).toBe("rules");
    expect(r.title).toBe("PUBLIC DATA ACCESS BILL, 2026");
    expect(r.clauses).toHaveLength(4);
    expect(r.clauses.every((c) => c.verbatim)).toBe(true);
    expect(r.warnings.join(" ")).toMatch(/not set up/);
    expect(r.matches[0]).toMatchObject({ slug: b.slug });
    expect(r.matches[0].changes).toMatchObject({ same: 2, changed: 1, added: 1, removed: 0 });
  });

  it("uses OpenAI when configured and flags text it did not copy exactly", async () => {
    ai.configured = true;
    ai.result = {
      title: "Public Data Access Bill, 2026", summary: "Opens government data.", sponsor: "Minister for Communications", versionLabel: "As gazetted",
      noticeNumber: "GN 12", documentDate: "2026-03-01", warnings: ["A memorandum precedes the bill."],
      parts: [{ title: "Part I — Access", clauses: [
        { num: 1, heading: "Duty to publish", text: "(1) A public institution shall publish datasets within sixty days. (2) Datasets shall be published in an open, machine-readable format." },
        { num: 2, heading: "Fees", text: "A public institution may not charge any fee." },
      ] }],
    };
    const r = await parseUpload(await user("clerk"), { name: "b.txt", bytes: enc(BILL_TXT) });
    expect(r).toMatchObject({ engine: "openai", versionLabel: "As gazetted", noticeNumber: "GN 12", documentDate: "2026-03-01", sponsor: "Minister for Communications" });
    expect(r.clauses.map((c) => c.verbatim)).toEqual([true, false]);
    expect(r.warnings.join(" ")).toMatch(/1 clause could not be matched/);
  });

  it("falls back to rules when the AI call fails", async () => {
    ai.configured = true;
    const r = await parseUpload(await user("clerk"), { name: "b.txt", bytes: enc(BILL_TXT) });
    expect(r.engine).toBe("rules");
    expect(r.clauses).toHaveLength(4);
    expect(r.warnings.join(" ")).toMatch(/could not read the file just now/);
  });
});

describe("saving an import", () => {
  const clauses = [
    { part: "Part I", heading: "Application", text: "This Act applies to every public building." },
    { part: "Part I", heading: "Standards", text: "The Minister shall prescribe accessibility standards." },
  ];

  it("starts a private draft for a verified MP, who becomes lead sponsor", async () => {
    const hon = await mp();
    const b = await importDraftBill(hon, { title: "Accessibility Bill, 2026", summary: "Makes public buildings accessible.", clauses, fileName: "draft.docx" });
    expect(b).toMatchObject({ track: "draft", visibility: "private", stage: "drafting", currentVersion: "0.1" });
    expect(await db.sponsorship.findFirst({ where: { billId: b.id, userId: hon.id, role: "lead" } })).toBeTruthy();
    expect(await db.clause.count({ where: { billId: b.id } })).toBe(2);
    await expect(importDraftBill(await user(), { title: "Accessibility Bill", summary: "Something useful.", clauses })).rejects.toThrow(/verified MPs/);
  });

  it("records a new version of a gazetted bill without touching the gazetted text", async () => {
    const b = await bill();
    const clerk = await user("clerk");
    const input = {
      billSlug: b.slug, label: "As amended by the Committee", reason: "Committee report adopted on 3 March.",
      clauses: [
        { part: "Part I", heading: "Duty to publish", text: "(1) A public institution shall publish datasets within sixty days. (2) Datasets shall be published in an open, machine-readable format." },
        { part: "Part I", heading: "Requests", text: "A person may request a dataset and the institution shall respond within thirty days of receipt of the request." },
        { part: "Part II", heading: "Appeals", text: "A person refused a dataset may appeal to the Commission within fourteen days." },
      ],
    };
    await expect(importBillVersion(clerk, { ...input, reason: "" })).rejects.toThrow(/public reason/);
    await expect(importBillVersion(await user(), input)).rejects.toThrow(/Only the Clerk/);
    const r = await importBillVersion(clerk, input);
    expect(r.version).toBe("1.1");
    const after = await db.clause.findMany({ where: { billId: b.id }, orderBy: { order: "asc" } });
    expect(after.map((c) => c.heading)).toEqual(["Duty to publish", "Requests", "Appeals", "Fees"]);
    expect(after[0].text).toMatch(/sixty days/);
    expect(after[0].gazettedText).toMatch(/ninety days/);
    expect(after[2]).toMatchObject({ key: "s4", gazettedText: null });
    expect(after[3].text).toBe("[Omitted in version 1.1]");
    expect(after[3].gazettedText).toMatch(/reasonable fee/);
    expect((await verifyChain(db, b)).valid).toBe(true);
    await expect(importBillVersion(clerk, { ...input, billSlug: b.slug })).rejects.toThrow(/matches the current text/);
  });

  it("lets only a draft's sponsors import a version, and drops clauses nobody has commented on", async () => {
    const hon = await mp();
    const b = await importDraftBill(hon, { title: "Accessibility Bill, 2026", summary: "Makes public buildings accessible.", clauses });
    const next = [{ part: "Part I", heading: "Application", text: "This Act applies to every public building and every building open to the public." }];
    await expect(importBillVersion(await user("clerk"), { billSlug: b.slug, label: "Draft 2", clauses: next })).rejects.toThrow(/sponsors/);
    const r = await importBillVersion(hon, { billSlug: b.slug, label: "Draft 2", clauses: next });
    expect(r.version).toBe("0.2");
    expect(await db.clause.count({ where: { billId: b.id } })).toBe(1);
  });
});
