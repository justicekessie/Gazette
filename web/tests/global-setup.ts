import { execSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import type { TestProject } from "vitest/node";

/**
 * Each run gets its own throwaway Postgres schema (e.g. test_3fa2c1), migrated from scratch and
 * dropped afterwards. Nothing outside that schema is touched.
 * Uses TEST_DATABASE_URL, or the local development database by default.
 */
export default function setup(project: TestProject) {
  const base = process.env.TEST_DATABASE_URL ?? "postgresql://gazette:gazette@localhost:5432/gazette";
  const schema = `test_${randomBytes(4).toString("hex")}`;
  const url = `${base}${base.includes("?") ? "&" : "?"}schema=${schema}`;
  const env = { ...process.env, DATABASE_URL: url, DIRECT_URL: url };
  execSync("npx prisma migrate deploy", { env, stdio: "ignore" });
  project.provide("databaseUrl", url);
  return () => {
    execSync("npx prisma db execute --stdin --schema prisma/schema.prisma", { env, input: `DROP SCHEMA IF EXISTS "${schema}" CASCADE;` });
  };
}

declare module "vitest" {
  export interface ProvidedContext { databaseUrl: string }
}
