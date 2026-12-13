// Browser error monitoring. Does nothing unless NEXT_PUBLIC_SENTRY_DSN is set, and the Sentry SDK
// is only downloaded when it is, so the app stays light on slow mobile connections. No session replay.
if (process.env.NEXT_PUBLIC_SENTRY_DSN) {
  void Promise.all([import("@sentry/nextjs"), import("@/lib/monitoring")]).then(([Sentry, { sentryOptions }]) =>
    Sentry.init(sentryOptions),
  );
}
