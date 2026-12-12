#!/usr/bin/env node
// Runs a command with DIRECT_URL filled in when it isn't set.
//
// prisma/schema.prisma reads the direct (unpooled) connection from DIRECT_URL.
// Vercel's Neon integration sets DATABASE_URL (pooled) and DATABASE_URL_UNPOOLED
// instead, so we fall back to DATABASE_URL_UNPOOLED, then to DATABASE_URL.
//
// Usage: node scripts/with-db-env.mjs <command> [args...]
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";

// Prisma reads .env itself, but only after this script has run, so load it here first
// (variables that are already set win, as they do in Prisma).
if (existsSync(".env")) process.loadEnvFile(".env");

const env = { ...process.env };
if (!env.DIRECT_URL) {
  const fallback = env.DATABASE_URL_UNPOOLED || env.DATABASE_URL;
  if (fallback) env.DIRECT_URL = fallback;
}

const [command, ...args] = process.argv.slice(2);
if (!command) {
  console.error("Usage: node scripts/with-db-env.mjs <command> [args...]");
  process.exit(1);
}

const result = spawnSync(command, args, { env, stdio: "inherit", shell: process.platform === "win32" });
if (result.error) {
  console.error(result.error.message);
  process.exit(1);
}
process.exit(result.status ?? 1);
