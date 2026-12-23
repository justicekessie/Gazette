import { deliverWhatsApp } from "../src/lib/services/whatsapp";
/**
 * Daily job: remind followers that public input on a bill closes within 3 days.
 * Safe to run repeatedly (each follower gets one reminder per bill).
 * Schedule with cron, e.g. `30 7 * * * cd /app/web && npm run jobs:reminders`.
 */
import { db } from "../src/lib/db";
import { sendClosingReminders } from "../src/lib/services/notifications";

sendClosingReminders()
  .then((n) => console.log(`Sent ${n} closing reminder${n === 1 ? "" : "s"}.`))
  .then(async()=>console.log("WhatsApp",await deliverWhatsApp()))
  .finally(() => db.$disconnect());
