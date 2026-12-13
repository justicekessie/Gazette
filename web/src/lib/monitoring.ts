import type { ErrorEvent, init } from "@sentry/nextjs";

type SentryOptions = NonNullable<Parameters<typeof init>[0]>;

/**
 * Shared Sentry settings. Error monitoring is off unless a DSN is set:
 * NEXT_PUBLIC_SENTRY_DSN (browser and server) or SENTRY_DSN (server only).
 *
 * Privacy: dataCollection turns off every optional category (user info, cookies, headers, bodies,
 * query strings, database query data, local variables in stack frames, AI inputs and outputs), for
 * errors and traces alike, and no session replay is recorded. Ghana Card and phone numbers are never stored in clear, but a
 * beforeSend filter strips anything that looks like one from messages as a second guard.
 */
export const sentryDsn = process.env.NEXT_PUBLIC_SENTRY_DSN || process.env.SENTRY_DSN || undefined;

export const sentryEnvironment =
  process.env.NEXT_PUBLIC_SENTRY_ENVIRONMENT || process.env.VERCEL_ENV || process.env.NODE_ENV;

const GHANA_CARD = /GHA-?\d{9}-?\d/gi;
const PHONE = /(?:\+?233|0)\d{9}\b/g;

export function scrub(text: string): string {
  return text.replace(GHANA_CARD, "[ghana-card]").replace(PHONE, "[phone]");
}

export function beforeSend(event: ErrorEvent): ErrorEvent {
  if (event.message) event.message = scrub(event.message);
  for (const ex of event.exception?.values ?? []) if (ex.value) ex.value = scrub(ex.value);
  if (event.request) {
    delete event.request.cookies;
    delete event.request.data;
    delete event.request.headers;
    if (event.request.query_string) event.request.query_string = "[filtered]";
  }
  delete event.user;
  return event;
}

/** Every key spelled out (Sentry 11 collects all of these by default). */
export const dataCollection = {
  userInfo: false,
  cookies: false,
  httpHeaders: { request: false, response: false },
  httpBodies: [],
  urlQueryParams: false,
  graphQL: { document: false, variables: false },
  genAI: { inputs: false, outputs: false },
  mcp: { inputs: false, outputs: false },
  databaseQueryData: false,
  queues: false,
  stackFrameVariables: false,
  frameContextLines: 5,
} satisfies Required<NonNullable<SentryOptions["dataCollection"]>>;

export const sentryOptions = {
  dsn: sentryDsn,
  enabled: Boolean(sentryDsn),
  environment: sentryEnvironment,
  dataCollection,
  tracesSampleRate: Number(process.env.NEXT_PUBLIC_SENTRY_TRACES_SAMPLE_RATE ?? 0),
  beforeSend,
} satisfies SentryOptions;
