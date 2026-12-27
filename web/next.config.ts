import type { NextConfig } from "next";
import { withSentryConfig } from "@sentry/nextjs/config";

const nextConfig: NextConfig = {
  poweredByHeader: false,
  // The PDF renderer (bill reports) loads its own fonts and WASM at run time; bundling it breaks that.
  serverExternalPackages: ["@react-pdf/renderer"],
  // pdfkit reads the metrics of each standard font the first time that font is drawn, through a
  // createRequire() built at run time (`require('./standard-fonts/Helvetica.cjs')`). Nothing names
  // those files statically, so the tracer that decides what goes into a serverless function leaves
  // them out: the report route then imports and reads its data happily and throws only when it comes
  // to draw, which is what took the bill report down in production. Name them here so they ship.
  outputFileTracingIncludes: {
    "/bills/[slug]/report": ["./node_modules/pdfkit/js/standard-fonts/**"],
  },
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Permissions-Policy", value: "camera=(self), microphone=(), geolocation=()" },
        ],
      },
    ];
  },
};

// Source maps are uploaded to Sentry only when SENTRY_AUTH_TOKEN, SENTRY_ORG and SENTRY_PROJECT are set
// (Vercel build env). Without them the build is unchanged; errors are still reported if a DSN is set.
const uploadSourceMaps = Boolean(process.env.SENTRY_AUTH_TOKEN && process.env.SENTRY_ORG && process.env.SENTRY_PROJECT);

export default uploadSourceMaps
  ? withSentryConfig(nextConfig, {
      org: process.env.SENTRY_ORG,
      project: process.env.SENTRY_PROJECT,
      authToken: process.env.SENTRY_AUTH_TOKEN,
      silent: !process.env.CI,
      widenClientFileUpload: true,
    })
  : nextConfig;
