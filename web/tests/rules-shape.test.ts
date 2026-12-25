import { describe, expect, it } from "vitest";
import { categoryOf, editionChanges, shapeRules } from "@/lib/rules-shape";
import { DEFAULT_RULES } from "@/lib/services/settings";

describe("Reading the rulebook", () => {
  it("splits the rules into sections with terms and tones", () => {
    const r = shapeRules(DEFAULT_RULES);
    expect(r.title).toBe("How Ghazette moderates");
    expect(r.sections.map((s) => s.tone)).toEqual(["remove", "return", "keep", "rights"]);
    expect(r.sections[0].items[0]).toEqual({ term: "Abuse", text: "threats, insults aimed at a person, hate based on who someone is." });
    expect(r.sections[2].items[0].term).toBeNull();
  });
  it("maps terms to moderation categories", () => {
    expect(["Abuse", "Personal information", "Spam", "Off topic", "Tone"].map(categoryOf)).toEqual(["abuse", "personal_info", "spam", "off_topic", null]);
  });
  it("lists lines added and removed between editions", () => {
    const c = editionChanges("## A\n- one\n- two", "## A\n- one\n- **three:** new");
    expect(c).toEqual({ added: ["three: new"], removed: ["two"] });
  });
});
