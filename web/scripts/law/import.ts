/**
 * Load the law library's data files into the database, each as a version waiting for a librarian's review.
 * Safe to run on every deploy: a source already imported (same checksum) is skipped.
 *   npm run law:import                 (every file in data/law)
 *   npm run law:import -- data/law/constitution-1992.json
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { importLaw, type LawDoc } from "../../src/lib/services/law";
import { db } from "../../src/lib/db";

(async () => {
  const args = process.argv.slice(2);
  const files = args.length ? args : readdirSync("data/law").filter((f) => f.endsWith(".json")).map((f) => join("data/law", f));
  for (const f of files) {
    const doc = JSON.parse(readFileSync(f, "utf8")) as LawDoc;
    const r = await importLaw(doc);
    console.log(`[law] ${doc.work.title}, ${doc.version.asAtLabel}: ${r.created ? "imported, waiting for review" : "refreshed" in r && r.refreshed ? "re-read from the same source, still waiting for review" : "already imported"}`);
  }
  await db.$disconnect();
})().catch((e) => { console.error(e); process.exit(1); });
