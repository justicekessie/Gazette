#!/usr/bin/env node
// Applies pending migrations as part of a production deployment, and at no other time.
//
// Vercel's build runs `prisma generate && next build`, which never touched the database, so a
// release that added a table went live against a database that did not have it: the feature then
// failed on its first use rather than at deploy time.
//
// Only a PRODUCTION deployment migrates. A preview must not, because Vercel's Neon integration hands
// previews the same DATABASE_URL as production unless database branching is set up: a migration on
// an unmerged branch would otherwise reach the live database before anyone had reviewed it. Set
// MIGRATE_ON_BUILD=1 to force it (for a preview against its own database, or to try this locally).
//
// Usage: node scripts/migrate-on-deploy.mjs
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";

if (existsSync(".env")) process.loadEnvFile(".env");

const forced = process.env.MIGRATE_ON_BUILD === "1";
const target = process.env.VERCEL_ENV; // production | preview | development, on Vercel only
const url = process.env.DATABASE_URL || process.env.DATABASE_URL_UNPOOLED;

// Reasons to do nothing. Each says so plainly in the build log, because a silent skip here is how a
// release reaches production without its tables.
const skip =
  !url ? "no DATABASE_URL is set"
  : forced ? null
  : target === undefined ? "this is not a Vercel deployment (set MIGRATE_ON_BUILD=1 to migrate anyway)"
  : target !== "production" ? `this is a ${target} deployment, not production`
  : null;

if (skip) {
  console.log(`[migrate] skipped: ${skip}`);
  process.exit(0);
}

console.log(`[migrate] applying pending migrations (${forced ? "MIGRATE_ON_BUILD=1" : "production deployment"})`);
// Through the db:migrate script, so "apply the migrations" is defined in one place, and so prisma
// is found: it lives in node_modules/.bin, which only npm puts on PATH.
const npm = process.platform === "win32" ? "npm.cmd" : "npm";
const r = spawnSync(npm, ["run", "--silent", "db:migrate"], { stdio: "inherit" });
if (r.error) {
  console.error(`[migrate] could not start: ${r.error.message}`);
  process.exit(1);
}
// A failure here stops the deployment on purpose: going live against a database that is missing what
// the new code expects is worse than not going live.
if (r.status !== 0) {
  console.error("[migrate] migrations failed, so this deployment is stopped before it goes live");
  process.exit(r.status ?? 1);
}
console.log("[migrate] database is up to date");
