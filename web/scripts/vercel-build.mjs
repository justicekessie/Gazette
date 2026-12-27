import { spawnSync } from "node:child_process";

// npm puts local binaries on PATH. Keep each tool's own output and exit status.
const steps = [
  ["Prisma client generation", process.execPath, "scripts/with-db-env.mjs", "prisma", "generate"],
  ["Database migrations", process.execPath, "scripts/with-db-env.mjs", "prisma", "migrate", "deploy"],
  ["Demo data", "tsx", "prisma/seed.ts", "--on-deploy"],
  ["Law library (imports new sources for review)", "tsx", "scripts/law/import.ts"],
  ["Next.js production build", "next", "build"],
  ["Administrator provisioning", "tsx", "scripts/bootstrap-admin.ts"],
];

for (const [label, command, ...args] of steps) {
  console.log("[Ghazette] Starting " + label);
  const result = spawnSync(command, args, { stdio: "inherit", shell: process.platform === "win32" });
  if (result.status !== 0) {
    const reason = result.error?.code ?? result.signal ?? "exit " + result.status;
    console.error("Error: [Ghazette] " + label + " failed (" + reason + "). See the preceding build output.");
    process.exit(result.status ?? 1);
  }
}
