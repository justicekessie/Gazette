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

import { lawCitations } from "@/lib/law-cite";
describe("Citations of Acts", () => {
  const acts = { "989": "right-to-information-act" };
  const links = (t: string, a: Record<string, string> = acts) => lawCitations(t, { acts: a, constitution: null }).filter((s) => s.href).map((s) => s.href);
  it("links sections of a published Act", () => {
    expect(links("as required by section 18 of the Right to Information Act, 2019 (Act 989)")).toEqual(["/law/right-to-information-act#sec_18", "/law/right-to-information-act"]);
    expect(links("sections 5 and 6 of the Right to Information Act, 2019 (Act 989)")).toEqual(["/law/right-to-information-act#sec_5", "/law/right-to-information-act#sec_6", "/law/right-to-information-act"]);
  });
  it("leaves Acts that are not in the library as text", () => {
    expect(links("section 4 of the Data Protection Act, 2012 (Act 843)")).toEqual([]);
  });
  it("keeps the text unchanged", () => {
    const t = "section 18 (1) of the Right to Information Act, 2019 (Act 989) and article 21 of the Constitution";
    expect(lawCitations(t, { acts, constitution: "/law/constitution" }).map((s) => s.text).join("")).toBe(t);
  });
});
