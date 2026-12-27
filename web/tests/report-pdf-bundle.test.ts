import { existsSync, readdirSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import nextConfig from "../next.config";

/**
 * pdfkit reads a standard font's metrics the first time that font is drawn, through a createRequire()
 * it builds at run time. Nothing names those files statically, so the tracer that decides what goes
 * into a serverless function leaves them out unless next.config.ts says otherwise: the report route
 * then imports and reads its data happily and throws only when it comes to draw. That is how the bill
 * report failed in production while every local run passed, so it is worth a test of its own.
 */

const require = createRequire(import.meta.url);
const dir = "node_modules/pdfkit/js/standard-fonts";

/** The fonts src/lib/report/pdf.tsx asks for, and the file pdfkit loads for each. */
const USED = { Helvetica: "Helvetica.cjs", "Helvetica-Bold": "HelveticaBold.cjs", "Times-Bold": "TimesBold.cjs", "Times-Italic": "TimesItalic.cjs" };

describe("the report's fonts reach the serverless bundle", () => {
  it("still finds pdfkit's standard fonts where the config says they are", () => {
    expect(existsSync(dir), `${dir} is gone: pdfkit moved its standard fonts, so the trace rule no longer matches`).toBe(true);
    for (const [font, file] of Object.entries(USED)) {
      expect(readdirSync(dir), `pdfkit no longer ships ${file}, which the report needs for ${font}`).toContain(file);
    }
  });

  it("names the report route and those fonts in outputFileTracingIncludes", () => {
    const includes = nextConfig.outputFileTracingIncludes ?? {};
    const route = Object.keys(includes).find((k) => k.includes("report"));
    expect(route, "no outputFileTracingIncludes entry for the report route").toBeTruthy();
    expect(includes[route!].some((g) => g.includes("pdfkit") && g.includes("standard-fonts"))).toBe(true);
  });

  it("keeps the renderer external, so it loads those fonts from disk rather than a bundle", () => {
    expect(nextConfig.serverExternalPackages).toContain("@react-pdf/renderer");
  });

  it("carries real metrics in each of those files", async () => {
    // pdfkit reaches them by relative path from inside its own bundle, past the package's exports map,
    // so load them the same way: by path. Each must parse and hold the metrics pdfkit asks for.
    for (const file of Object.values(USED)) {
      const metrics = require(resolve(dir, file));
      expect(typeof (metrics.default ?? metrics), file).toBe("object");
    }
  });
});
