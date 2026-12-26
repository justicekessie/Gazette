import { describe, expect, it } from "vitest";
import { constitutionCitations } from "@/lib/law-cite";

const linked = (t: string, inside = false) => constitutionCitations(t, { inside }).filter((s) => s.article).map((s) => s.article);

describe("Citations of the Constitution", () => {
  it("finds a single article", () => {
    expect(linked("Subject to article 108 of the Constitution, the Minister may")).toEqual(["108"]);
  });
  it("finds several articles and keeps clause brackets as text", () => {
    expect(linked("under articles 106 and 108 of the Constitution")).toEqual(["106", "108"]);
    const s = constitutionCitations("article 19(2)(a) of the Constitution");
    expect(s.map((x) => x.text).join("")).toBe("article 19(2)(a) of the Constitution");
    expect(linked("article 19(2)(a) of the Constitution")).toEqual(["19"]);
  });
  it("links 'this Constitution' only inside the Constitution", () => {
    expect(linked("paragraph (a) of article 108 of this Constitution")).toEqual([]);
    expect(linked("paragraph (a) of article 108 of this Constitution", true)).toEqual(["108"]);
  });
  it("leaves other text alone", () => {
    expect(linked("section 4 of the Act")).toEqual([]);
    expect(constitutionCitations("No citation here.")).toEqual([{ text: "No citation here." }]);
  });
});
