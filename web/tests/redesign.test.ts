import { describe, expect, it } from "vitest";
import { alignVersions, collapseSame, countMarks, periodParts, relatedLaw } from "@/lib/compare";
import { clauseStatus } from "@/lib/fingerprint";

const c = (key: string, num: number, text: string) => ({ key, num, heading: `H${num}`, text });

describe("clause fingerprint status", () => {
  it("ranks conflict over debate over amendment", () => {
    expect(clauseStatus({ amended: true, openRequests: 2, conflictFlag: false, underReview: 0 })).toBe("conflict");
    expect(clauseStatus({ amended: false, openRequests: 1, conflictFlag: true, underReview: 0 })).toBe("conflict");
    expect(clauseStatus({ amended: true, openRequests: 0, conflictFlag: false, underReview: 3 })).toBe("debated");
    expect(clauseStatus({ amended: true, openRequests: 0, conflictFlag: false, underReview: 0 })).toBe("amended");
    expect(clauseStatus({ amended: false, openRequests: 0, conflictFlag: false, underReview: 0 })).toBe("settled");
  });
});

describe("compare versions", () => {
  const from = [c("s1", 1, "Short title."), c("s2", 2, "A fee may be charged."), c("s3", 3, "Repealed text.")];
  const to = [c("s1", 1, "Short  title."), c("s2", 2, "No fee shall be charged."), c("s4", 4, "A new duty.")];
  const rows = alignVersions(from, to);

  it("marks same, changed, added and removed clauses, ignoring whitespace", () => {
    expect(rows.map((r) => [r.key, r.mark])).toEqual([["s1", "same"], ["s2", "changed"], ["s4", "added"], ["s3", "removed"]]);
    expect(countMarks(rows)).toEqual({ changed: 1, added: 1, removed: 1 });
  });

  it("groups runs of unchanged clauses", () => {
    const grouped = collapseSame(alignVersions([c("a", 1, "x"), c("b", 2, "y"), c("d", 3, "z")], [c("a", 1, "x"), c("b", 2, "y"), c("d", 3, "w")]));
    expect(grouped).toHaveLength(2);
    expect("same" in grouped[0] && grouped[0].same.map((r) => r.num)).toEqual([1, 2]);
  });
});

describe("compare with existing law", () => {
  const refs = [{ citation: "Act 989, s.23", title: "Right to Information Act", text: "An application for access to information shall be dealt with not later than fourteen days after receipt of the application.", isSample: true }];

  it("finds the matching Act and flags a different time limit", () => {
    const [m] = relatedLaw([c("s7", 7, "A request for access to information shall be dealt with within thirty days after receipt of the request.")], refs, 0.12);
    expect(m.ref.citation).toBe("Act 989, s.23");
    expect(m.ours).toEqual([30]);
    expect(m.theirs).toEqual([14]);
    expect(m.differs).toBe(true);
  });

  it("ignores clauses with little in common", () => {
    expect(relatedLaw([c("s1", 1, "This Act may be cited as the Fisheries Act.")], refs, 0.12)).toEqual([]);
  });

  it("splits out time periods for highlighting", () => {
    expect(periodParts("within thirty days of receipt").filter((p) => p.period).map((p) => p.text)).toEqual(["thirty days"]);
    expect(periodParts("no period here")).toEqual([{ text: "no period here", period: false }]);
  });
});
