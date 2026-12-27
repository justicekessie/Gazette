import { randomUUID } from "node:crypto";
import { currentUser } from "@/lib/auth";
import { isOfficial } from "@/lib/permissions";
import { scrub, sentryDsn } from "@/lib/monitoring";
import { billReport } from "@/lib/services/report";
import { renderReportPdf } from "@/lib/report/pdf";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

/**
 * The bill report is a PDF built on request, so a failure here used to reach the reader as a bare 500
 * ("this page isn't working") with nothing to go on. Each stage is now named, logged under [report]
 * and reported to Sentry, and the reader gets a page that says which stage failed and a reference to
 * quote. Officials, who are this report's audience, also see the error itself.
 */
type Stage = "read the bill's record" | "build the PDF";

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

function page(status: number, title: string, body: string, slug: string) {
  return new Response(
    `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)} · Ghazette</title>
<style>body{font-family:system-ui,sans-serif;max-width:40rem;margin:0 auto;padding:5rem 1.5rem;color:#0f1a14;line-height:1.5}
h1{font-size:1.5rem;margin:0 0 .75rem}p{margin:0 0 .75rem}code{background:#f7f8f7;padding:.1rem .3rem;border-radius:3px;font-size:.85em}
a{color:#0a6b47}.ref{color:#5d6862;font-size:.85rem}</style></head>
<body><h1>${esc(title)}</h1>${body}
<p><a href="/bills/${esc(slug)}">Back to the bill</a></p></body></html>`,
    { status, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "private, no-store" } },
  );
}

/** Logs under [report], reports to Sentry when a DSN is set, and returns a reference for the reader. */
async function report(stage: Stage, slug: string, error: unknown): Promise<string> {
  console.error(`[report] failed to ${stage} for bill "${slug}"`, error);
  if (!sentryDsn) return randomUUID().slice(0, 8);
  try {
    const Sentry = await import("@sentry/nextjs");
    const id = Sentry.captureException(error, { tags: { feature: "bill-report", stage }, extra: { slug } });
    return id ?? randomUUID().slice(0, 8);
  } catch {
    return randomUUID().slice(0, 8);
  }
}

/** GET the bill report for MPs as a PDF. ?view=1 opens it in the browser instead of downloading it. */
export async function GET(req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  let stage: Stage = "read the bill's record";
  let official = false;
  try {
    const user = await currentUser();
    official = isOfficial(user);
    const data = await billReport(slug, user);
    if (!data) {
      return page(404, "Report not found", "<p>This bill has no report. Reports cover bills that have been gazetted and laid before Parliament; a draft bill has its own workspace instead.</p>", slug);
    }

    stage = "build the PDF";
    const pdf = await renderReportPdf(data);
    const day = data.generatedAt.slice(0, 10);
    const inline = new URL(req.url).searchParams.get("view") === "1";
    return new Response(new Uint8Array(pdf), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `${inline ? "inline" : "attachment"}; filename="${slug.replace(/[^a-z0-9-]/gi, "")}-report-${day}.pdf"`,
        "Cache-Control": "private, no-store",
      },
    });
  } catch (e) {
    const ref = await report(stage, slug, e);
    const detail = official && e instanceof Error ? `<p><code>${esc(scrub(`${e.name}: ${e.message}`))}</code></p>` : "";
    return page(
      500,
      "The report could not be built",
      `<p>Gazette could not ${esc(stage)} for this bill, so the PDF was not produced. The bill's own page still shows the full public record.</p>${detail}<p class="ref">Reference: ${esc(ref)}${sentryDsn ? "" : " · set a Sentry DSN to collect these automatically"}</p>`,
      slug,
    );
  }
}
