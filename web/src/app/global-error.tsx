"use client";

import { useEffect } from "react";

// Last-resort error page (the root layout itself failed). Reports the error when monitoring is on.
export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    if (!process.env.NEXT_PUBLIC_SENTRY_DSN) return;
    void Promise.all([import("@sentry/nextjs"), import("@/lib/monitoring")]).then(([Sentry, { sentryOptions }]) => {
      if (!Sentry.getClient()) Sentry.init(sentryOptions);
      Sentry.captureException(error);
    });
  }, [error]);

  return (
    <html lang="en">
      <body style={{ fontFamily: "system-ui, sans-serif", textAlign: "center", paddingTop: 80 }}>
        <h1>Something went wrong</h1>
        <p>We have been told about it. Please try again.</p>
        {error.digest && <p style={{ color: "#666", fontSize: 13 }}>Reference: {error.digest}</p>}
        <button onClick={reset}>Try again</button>
      </body>
    </html>
  );
}
