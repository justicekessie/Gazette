import { inject } from "vitest";

// Point Prisma at this run's schema before any test imports the database client.
process.env.DATABASE_URL = inject("databaseUrl");
