import { spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, mkdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterAll, describe, expect, it } from "vitest";

/**
 * When a deployment may apply migrations.
 *
 * A release that adds a table used to go live against a database that did not have it, so the
 * feature failed on its first use rather than at deploy time. The build now migrates — but only on
 * a production deployment. Vercel's Neon integration hands previews the same DATABASE_URL as
 * production unless database branching is set up, so a preview that migrated would change the live
 * database from an unmerged branch. That is the case worth a test.
 */

const root = resolve(__dirname, "..");
const script = "scripts/migrate-on-deploy.mjs";

/** Runs the real script, with only the environment under test. */
function run(env: Record<string, string | undefined>, cwd = root) {
  const base = { ...process.env, ...env };
  for (const [k, v] of Object.entries(env)) if (v === undefined) delete base[k];
  const r = spawnSync("node", [cwd === root ? script : join(cwd, script)], { cwd, env: base, encoding: "utf8" });
  return { out: `${r.stdout}${r.stderr}`, status: r.status };
}

const temps: string[] = [];
afterAll(() => { for (const t of temps) rmSync(t, { recursive: true, force: true }); });

describe("when a deployment applies migrations", () => {
  it("does not migrate from a preview, which may share the live database", () => {
    const r = run({ VERCEL_ENV: "preview", MIGRATE_ON_BUILD: undefined });
    expect(r.status).toBe(0);
    expect(r.out).toContain("skipped");
    expect(r.out).toContain("preview");
    expect(r.out).not.toContain("applying pending migrations");
  });

  it("does not migrate from a development deployment", () => {
    const r = run({ VERCEL_ENV: "development", MIGRATE_ON_BUILD: undefined });
    expect(r.status).toBe(0);
    expect(r.out).not.toContain("applying pending migrations");
  });

  it("does not migrate when the build is not a deployment at all", () => {
    // A laptop, or CI, which applies migrations itself as a separate step.
    const r = run({ VERCEL_ENV: undefined, MIGRATE_ON_BUILD: undefined });
    expect(r.status).toBe(0);
    expect(r.out).not.toContain("applying pending migrations");
  });

  it("does not migrate when there is no database to migrate", () => {
    // From a directory with no .env, so nothing fills DATABASE_URL in behind us.
    const dir = mkdtempSync(join(tmpdir(), "migrate-test-"));
    temps.push(dir);
    mkdirSync(join(dir, "scripts"));
    for (const f of ["migrate-on-deploy.mjs", "with-db-env.mjs"]) cpSync(join(root, "scripts", f), join(dir, "scripts", f));
    const r = run({ VERCEL_ENV: "production", DATABASE_URL: undefined, DATABASE_URL_UNPOOLED: undefined, MIGRATE_ON_BUILD: undefined }, dir);
    expect(r.status).toBe(0);
    expect(r.out).toContain("no DATABASE_URL");
  });

  it("migrates on a production deployment, and stops the deployment if that fails", () => {
    // Pointed at a port nothing is listening on: it must try, and a failure must not go live.
    const nowhere = "postgresql://u:p@127.0.0.1:1/none";
    const r = run({ VERCEL_ENV: "production", DATABASE_URL: nowhere, DATABASE_URL_UNPOOLED: nowhere, DIRECT_URL: nowhere, MIGRATE_ON_BUILD: undefined });
    expect(r.out).toContain("applying pending migrations");
    expect(r.out).toContain("production deployment");
    expect(r.status).not.toBe(0);
    expect(r.out).toContain("stopped before it goes live");
  });

  it("can be forced, for a preview that has a database of its own", () => {
    const nowhere = "postgresql://u:p@127.0.0.1:1/none";
    const r = run({ VERCEL_ENV: "preview", MIGRATE_ON_BUILD: "1", DATABASE_URL: nowhere, DATABASE_URL_UNPOOLED: nowhere, DIRECT_URL: nowhere });
    expect(r.out).toContain("MIGRATE_ON_BUILD=1");
    expect(r.out).toContain("applying pending migrations");
  });

  it("is in the build, before the build itself", () => {
    const pkg = JSON.parse(spawnSync("cat", ["package.json"], { cwd: root, encoding: "utf8" }).stdout) as { scripts: Record<string, string> };
    expect(pkg.scripts.build).toContain(script);
    expect(pkg.scripts.build.indexOf(script)).toBeLessThan(pkg.scripts.build.indexOf("next build"));
  });
});
