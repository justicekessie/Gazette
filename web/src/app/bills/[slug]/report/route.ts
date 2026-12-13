import { currentUser } from "@/lib/auth";
import { billReport } from "@/lib/services/report";
import { renderReportPdf } from "@/lib/report/pdf";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

/** GET the bill report for MPs as a PDF. ?view=1 opens it in the browser instead of downloading it. */
export async function GET(req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const report = await billReport(slug, await currentUser());
  if (!report) return new Response("Bill not found", { status: 404 });
  const pdf = await renderReportPdf(report);
  const day = report.generatedAt.slice(0, 10);
  const inline = new URL(req.url).searchParams.get("view") === "1";
  return new Response(new Uint8Array(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `${inline ? "inline" : "attachment"}; filename="${slug.replace(/[^a-z0-9-]/gi, "")}-report-${day}.pdf"`,
      "Cache-Control": "private, no-store",
    },
  });
}
