import { describe, expect, it } from "vitest";
import { crossReferences, definedTerms, nextMarker, numberingIssues, parseStructure } from "@/lib/legal-text";

const T = "(1) A public institution shall publish the datasets listed in the First Schedule. (2) A dataset shall not be published if it (a) identifies an individual; (b) would prejudice national security; or (c) is privileged.";

describe("legal text structure", () => {
  it("splits subsections, paragraphs and subparagraphs", () => {
    const p = parseStructure(T);
    expect(p.map((x) => [x.level, x.label])).toEqual([[1, "1"], [1, "2"], [2, "a"], [2, "b"], [2, "c"]]);
    expect(parseStructure("(1) The Board may (a) appoint staff; and (b) set fees, but (i) not above cost; and (ii) only by notice.").map((x) => x.label)).toEqual(["1", "a", "b", "i", "ii"]);
  });
  it("does not treat a reference to a subsection as a new one", () => {
    expect(parseStructure("A person who contravenes subsection (1) commits an offence.")).toHaveLength(1);
  });
  it("finds gaps in the numbering", () => {
    expect(numberingIssues(parseStructure("(1) One. (3) Three."))).toEqual(["(3) should be (2)"]);
    expect(numberingIssues(parseStructure(T))).toEqual([]);
  });
  it("checks cross-references against the bill", () => {
    expect(crossReferences("as required by section 4 and sections 2 and 9", [1, 2, 3, 4])).toEqual([{ num: 4, ok: true }, { num: 2, ok: true }, { num: 9, ok: false }]);
  });
  it("finds defined terms and the next marker", () => {
    expect(definedTerms("In this Act “dataset” means a collection of data; “public institution” includes an assembly.")).toEqual(["dataset", "public institution"]);
    expect(nextMarker("(1) One. (2) Two.", 1)).toBe("(3)");
    expect(nextMarker("(1) It may (a) do this;", 2)).toBe("(b)");
  });
});
