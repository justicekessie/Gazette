import { db } from "../src/lib/db";
import { BootstrapConfigError, provisionAdmin } from "./provision-admin";

provisionAdmin(process.env)
  .then((status) => console.log("Administrator bootstrap", status))
  .catch((error) => {
    // Avoid printing Prisma inputs or deployment secrets.
    const reason = error instanceof BootstrapConfigError
      ? error.message
      : /^P[0-9]{4}$/.test(error?.code)
        ? "Prisma " + error.code + ". Check the production database connection and migrations."
        : "Check APP_SECRET and database configuration.";
    console.error("Error: [Ghazette] Administrator provisioning failed. " + reason);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
