import { describe, expect, it } from "vitest";
import { consistencyHeuristics, dayPeriods, structuralChecks, type CheckInput } from "@/lib/ai/rules";
import { diffWords, similarity, subsections } from "@/lib/text";

describe("subsections", () => {
  it("splits at numbered subsections but not at cross-references", () => {
    expect(subsections("(1) A landlord shall not demand rent. (2) A person who contravenes subsection (1) commits an offence.")).toEqual([
      "(1) A landlord shall not demand rent.",
      "(2) A person who contravenes subsection (1) commits an offence.",
    ]);
  });
});

const clauses = [
  { key: "s1", num: 1, heading: "Duty to publish", text: "Datasets shall be published in an open, machine-readable format." },
  { key: "s2", num: 2, heading: "Fees", text: "A public institution may charge a reasonable fee for access to a dataset." },
  { key: "s3", num: 3, heading: "Requests", text: "A person may request a dataset; the institution shall respond within thirty days of receipt of the request." },
];
const refs = [{ citation: "Act 989, s.23", title: "Right to Information Act", text: "An application for access to information shall be dealt with not later than fourteen days after receipt of the application.", isSample: true }];
const input = (clauseKey: string, newText: string): CheckInput => ({ billTitle: "T", clauses, clauseKey, newText, references: refs });

describe("structural checks", () => {
  it("flags references to sections that do not exist", () => {
    const f = structuralChecks(input("s2", "A public institution shall comply with section 9 before charging."));
    expect(f.map((x) => x.title)).toContain("Broken cross-reference");
  });
  it("accepts references to existing sections", () => {
    expect(structuralChecks(input("s2", "A public institution shall comply with section 1 before publishing data."))).toEqual([]);
  });
  it("flags 'will' and 'and/or'", () => {
    const f = structuralChecks(input("s2", "The institution will publish data and/or reports each year."));
    expect(f.filter((x) => x.title === "Drafting style")).toHaveLength(2);
  });
  it("rejects empty clauses", () => {
    expect(structuralChecks(input("s2", " "))[0].level).toBe("conflict");
  });
});

describe("consistency heuristics", () => {
  it("detects a fee clause conflicting with an open-access duty", () => {
    const f = consistencyHeuristics(input("s2", "A public institution may charge a reasonable fee for access to a dataset."));
    expect(f.some((x) => x.level === "conflict" && x.sources.includes("Section 1"))).toBe(true);
  });
  it("does not treat 'shall not charge a fee' as permission to charge", () => {
    const f = consistencyHeuristics(input("s2", "A public institution shall not charge a fee for access to a dataset published under section 1."));
    expect(f.filter((x) => x.level === "conflict")).toEqual([]);
  });
  it("warns when a time limit differs from related reference law", () => {
    const f = consistencyHeuristics(input("s3", "A person may request a dataset; the institution shall respond within thirty days of receipt of the request."));
    expect(f.some((x) => x.title.includes("Act 989"))).toBe(true);
  });
  it("is quiet when the time limit matches", () => {
    const f = consistencyHeuristics(input("s3", "A person may request a dataset; the institution shall respond within fourteen days of receipt of the request."));
    expect(f).toEqual([]);
  });
  it("parses day periods in words and digits", () => {
    expect(dayPeriods("within fourteen days or 30 working days")).toEqual([14, 30]);
  });
});

describe("text utilities", () => {
  it("diffs words", () => {
    expect(diffWords("may charge a fee", "shall not charge a fee")).toEqual([
      { t: "-", text: "may" }, { t: "+", text: "shall not" }, { t: "=", text: "charge a fee" },
    ]);
  });
  it("scores similar texts higher", () => {
    expect(similarity("fees lock out students and journalists", "students and journalists cannot pay fees")).toBeGreaterThan(similarity("fees lock out students", "rivers need protection"));
  });
  it("splits subsections", () => {
    expect(subsections("(1) One thing. (2) Another thing.")).toEqual(["(1) One thing.", "(2) Another thing."]);
  });
});
