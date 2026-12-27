import { existsSync, readFileSync } from "node:fs";
import { dirname, relative, resolve } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Nothing the demo-data seed loads may be server-only.
 *
 * `import "server-only"` throws the moment it is loaded outside a Server Component, and the seed and
 * the other build scripts run under tsx, not Next. A static import of a server-only module anywhere
 * in their reach stops a deployment at "Demo data failed", which is a long way from the import that
 * caused it. Reach such a module with `await import(...)` inside the function that needs it instead,
 * as the services here already do.
 */

const src = resolve(__dirname, "..");

/** Follows static imports only: a dynamic `await import()` is exactly the fix, so it is not followed. */
function staticallyReaches(entry: string) {
  const seen = new Set<string>();
  const serverOnly: string[] = [];
  const walk = (file: string) => {
    if (seen.has(file)) return;
    seen.add(file);
    const code = readFileSync(file, "utf8");
    if (/^\s*import\s+["']server-only["']/m.test(code)) serverOnly.push(relative(src, file));
    // `import ... from "x"`, `export ... from "x"` and bare `import "x"`, but never `import("x")`.
    const specs = [...code.matchAll(/^\s*(?:import|export)[^;\n]*?["']([^"']+)["']/gm)].map((m) => m[1]);
    for (const spec of specs) {
      const base = spec.startsWith("@/") ? resolve(src, "src", spec.slice(2))
        : spec.startsWith(".") ? resolve(dirname(file), spec)
        : null; // a package, not ours
      if (!base) continue;
      for (const candidate of [base, `${base}.ts`, `${base}.tsx`, resolve(base, "index.ts")]) {
        if (existsSync(candidate) && !candidate.endsWith("/")) {
          try { if (readFileSync(candidate).length) { walk(candidate); break; } } catch { /* a directory */ }
        }
      }
    }
  };
  walk(resolve(src, entry));
  return { files: seen, serverOnly };
}

describe("what the build's own scripts load", () => {
  // Every step of scripts/vercel-build.mjs that runs under tsx rather than Next.
  const entries = ["prisma/seed.ts", "scripts/law/import.ts", "scripts/bootstrap-admin.ts"];

  for (const entry of entries) {
    it(`${entry} reaches no server-only module`, () => {
      const { serverOnly } = staticallyReaches(entry);
      expect(serverOnly, `${entry} statically imports server-only code, which throws under tsx and fails the deployment`).toEqual([]);
    });
  }

  it("still reaches the services it is meant to, so the check is not vacuous", () => {
    const { files } = staticallyReaches("prisma/seed.ts");
    const names = [...files].map((f) => relative(src, f));
    expect(names).toContain("src/lib/services/notifications.ts");
    expect(names).toContain("src/lib/services/proposals.ts");
    expect(names.length).toBeGreaterThan(20);
  });

  it("notifications.ts reaches push only when it is running, never at load", () => {
    const code = readFileSync(resolve(src, "src/lib/services/notifications.ts"), "utf8");
    expect(code).not.toMatch(/^\s*import\s+\{[^}]*\}\s+from\s+["']\.\/push["']/m);
    expect(code).toMatch(/await import\(["']\.\/push["']\)/);
  });
});
