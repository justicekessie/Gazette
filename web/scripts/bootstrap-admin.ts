import { db } from "../src/lib/db";
import { provisionAdmin } from "./provision-admin";

provisionAdmin(process.env)
  .then((status) => console.log("Administrator bootstrap", status))
  .catch((error) => {
    // Avoid printing Prisma inputs or deployment secrets.
    console.error(
      error instanceof Error && /^(Set ADMIN_EMAIL|ADMIN_EMAIL already)/.test(error.message)
        ? error.message
        : "Administrator provisioning failed. Check APP_SECRET and database configuration.",
    );
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
