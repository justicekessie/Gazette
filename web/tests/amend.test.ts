import { describe, expect, it } from "vitest";
import { amendingBillTitle, draftAmendment, insertedLabel, type AmendProvision } from "@/lib/amend";

const act = { kind: "act", title: "Right to Information Act, 2019 (Act 989)", citation: "Act 989" };
const constitution = { kind: "constitution", title: "Constitution of the Republic of Ghana, 1992", citation: "1992 Constitution" };
const s1: AmendProvision = { kind: "section", num: "1", heading: "Right of access to information", blocks: [
  { level: 1, label: "1", text: "A person has the right to information, subject to the provisions of this Act." },
  { level: 1, label: "2", text: "The right may be exercised through an application made in accordance with section 18." },
  { level: 1, label: "3", text: "A person may apply for information without giving a reason for the application." },
] };

describe("Drafting an amendment", () => {
  it("substitutes a subsection", () => {
    const d = draftAmendment(act, s1, { kind: "substitute", target: "2", text: "The right may be exercised through an application made in writing or by electronic means." });
    expect(d.heading).toBe("Amendment of section 1 of Act 989");
    expect(d.clause).toBe("Section 1 of the Right to Information Act, 2019 (Act 989) is amended by the substitution for subsection (2) of\n\n“(2) The right may be exercised through an application made in writing or by electronic means.”");
    expect(d.after).toContain("(2) The right may be exercised through an application made in writing");
    expect(d.after).toContain("(3) A person may apply");
  });
  it("changes words, or deletes them", () => {
    expect(draftAmendment(act, s1, { kind: "words", target: "3", find: "without giving a reason", replace: "without stating a reason" }).clause)
      .toBe("Section 1 of the Right to Information Act, 2019 (Act 989) is amended in subsection (3) by the substitution for “without giving a reason” of “without stating a reason”.");
    expect(draftAmendment(act, s1, { kind: "words", target: null, find: ", subject to the provisions of this Act", replace: "" }).clause)
      .toBe("Section 1 of the Right to Information Act, 2019 (Act 989) is amended by the deletion of “, subject to the provisions of this Act”.");
    expect(draftAmendment(act, s1, { kind: "words", target: "1", find: "not there", replace: "x" }).error).toMatch(/does not appear/);
  });
  it("inserts a new subsection with the next label", () => {
    const d = draftAmendment(act, s1, { kind: "insert", target: "3", text: "A public institution shall acknowledge an application within three days." });
    expect(d.clause).toContain("is amended by the insertion after subsection (3) of\n\n“(3A) A public institution shall acknowledge");
    expect(insertedLabel("3", ["1", "2", "3", "3A"])).toBe("3B");
  });
  it("repeals a section or a subsection", () => {
    expect(draftAmendment(act, s1, { kind: "repeal", target: null }).clause).toBe("Section 1 of the Right to Information Act, 2019 (Act 989) is repealed.");
    expect(draftAmendment(act, s1, { kind: "repeal", target: null }).heading).toBe("Repeal of section 1 of Act 989");
    expect(draftAmendment(act, s1, { kind: "repeal", target: "2" }).clause).toBe("Section 1 of the Right to Information Act, 2019 (Act 989) is amended by the repeal of subsection (2).");
  });
  it("speaks of articles and clauses for the Constitution", () => {
    const a = { kind: "article", num: "21", heading: "GENERAL FUNDAMENTAL FREEDOMS", blocks: [{ level: 1, label: "1", text: "All persons shall have the right to" }] };
    const d = draftAmendment(constitution, a, { kind: "words", target: "1", find: "All persons", replace: "Every person" });
    expect(d.heading).toBe("Amendment of article 21 of the Constitution");
    expect(d.clause).toBe("Article 21 of the Constitution is amended in clause (1) by the substitution for “All persons” of “Every person”.");
  });
  it("names the amending bill", () => {
    expect(amendingBillTitle(act, 2027)).toBe("Right to Information (Amendment) Bill, 2027");
    expect(amendingBillTitle({ kind: "act", title: "Data Protection Act, 2012 (Act 843)", citation: "Act 843" }, 2027)).toBe("Data Protection (Amendment) Bill, 2027");
  });
});

import { beforeEach } from "vitest";
import { db } from "@/lib/db";
import { appendDraftClause, editableDrafts, startDraft } from "@/lib/services/drafts";
import { fileIdea } from "@/lib/services/house";
import { mpUser, reset, user } from "./fixtures";

describe("Sending an amendment on", () => {
  beforeEach(reset);
  const d = draftAmendment(act, s1, { kind: "words", target: "3", find: "without giving a reason", replace: "without stating a reason" });

  it("starts an amending bill with the clause after the short title", async () => {
    const mp = await mpUser();
    const bill = await startDraft(mp, { title: amendingBillTitle(act, 2027), summary: "Amends section 1 of Act 989." });
    expect(await editableDrafts(mp)).toEqual([{ slug: bill.slug, title: "Right to Information (Amendment) Bill, 2027" }]);
    await appendDraftClause(mp, bill.slug, { heading: d.heading, text: d.clause });
    const clauses = await db.clause.findMany({ where: { billId: bill.id }, orderBy: { order: "asc" } });
    expect(clauses.map((c) => c.heading)).toEqual(["Short title", "Amendment of section 1 of Act 989"]);
    expect(clauses[1].text).toContain("by the substitution for “without giving a reason” of “without stating a reason”");
  });

  it("only lets a draft's sponsors add to it", async () => {
    const bill = await startDraft(await mpUser(), { title: "Right to Information (Amendment) Bill, 2027", summary: "Amends section 1 of Act 989." });
    await expect(appendDraftClause(await mpUser("Hon. Other"), bill.slug, { heading: d.heading, text: d.clause })).rejects.toThrow(/sponsors/);
  });

  it("lets a citizen send it as a bill idea", async () => {
    const idea = await fileIdea(await user(), { title: d.heading, problem: "Applicants are being asked for reasons, which the Act says they need not give.", proposal: `${d.heading}\n\n${d.clause}`, tags: "Act 989" });
    expect(idea.proposal).toContain("Section 1 of the Right to Information Act, 2019 (Act 989) is amended");
  });
});
