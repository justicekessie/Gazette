import * as Sentry from "@sentry/nextjs";
import { sentryOptions } from "@/lib/monitoring";

// Server and edge error monitoring. Does nothing unless a Sentry DSN is set (see src/lib/monitoring.ts).
export function register() {
  if (sentryOptions.enabled) Sentry.init(sentryOptions);
}

export const onRequestError = Sentry.captureRequestError;
