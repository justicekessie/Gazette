import type { BusinessPlan } from "./services/house";

/** A draft business statement for the week, grouped by Order Paper section, from the chosen bills. */
export function businessStatement(plan: BusinessPlan, slugs: string[]) {
  const chosen = plan.items.filter((i) => slugs.includes(i.slug));
  const fmt = (s: string) => new Date(`${s}T00:00:00Z`).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
  const lines = [
    "BUSINESS STATEMENT (DRAFT)",
    `For the week beginning ${fmt(plan.weekOf)}`,
    "",
    "Mr Speaker, the Business Committee met and determined the business of the House for the week. Subject to your direction, the following Bills are expected to be taken:",
  ];
  const sections = [...new Set(chosen.map((c) => c.section))];
  for (const s of sections) {
    lines.push("", s.toUpperCase());
    chosen.filter((c) => c.section === s).forEach((c, i) => {
      lines.push(`${i + 1}. ${c.title}${c.committee && c.item !== "First Reading" ? ` (${c.committee})` : ""}${c.billType === "private_member" ? " [Private Member's Bill]" : ""}`);
      if (!c.eligible) lines.push(`   Note: ${c.notes[0] ?? "not yet eligible"}`);
    });
  }
  if (!chosen.length) lines.push("", "No Bills are scheduled for this week.");
  lines.push("", "Mr Speaker, I beg to present the Business Statement for the ensuing week.", "", "This is a draft prepared on Ghazette from the public record. The Business Committee settles the final statement.");
  return lines.join("\n");
}
