import { beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "@/lib/db";
import { bill, reset, user } from "./fixtures";

/**
 * The PDF report is built on request, so a failure used to reach the reader as a bare 500 and Chrome's
 * "this page isn't working". These cover what the route answers instead: a PDF, a readable "not found"
 * page for a bill that has no report, and a readable failure page that names the stage and a reference.
 */

const session = vi.hoisted(() => ({ user: null as { id: string; role: string } | null }));
vi.mock("@/lib/auth", () => ({ currentUser: async () => session.user }));

const pdf = vi.hoisted(() => ({ fail: null as Error | null }));
vi.mock("@/lib/report/pdf", async (orig) => {
  const real = await orig<typeof import("@/lib/report/pdf")>();
  return { ...real, renderReportPdf: async (r: Parameters<typeof real.renderReportPdf>[0]) => {
    if (pdf.fail) throw pdf.fail;
    return real.renderReportPdf(r);
  } };
});

const { GET } = await import("@/app/bills/[slug]/report/route");

const get = (slug: string, query = "") => GET(new Request(`https://example.test/bills/${slug}/report${query}`), { params: Promise.resolve({ slug }) });

beforeEach(async () => { await reset(); session.user = null; pdf.fail = null; });

describe("bill report route", () => {
  it("returns the report as a PDF, named for the bill and the day", async () => {
    const b = await bill();
    const res = await get(b.slug);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("application/pdf");
    expect(res.headers.get("content-disposition")).toMatch(new RegExp(`^attachment; filename="${b.slug}-report-\\d{4}-\\d{2}-\\d{2}\\.pdf"$`));
    expect(Buffer.from(await res.arrayBuffer()).subarray(0, 5).toString()).toBe("%PDF-");
  });

  it("opens in the browser with ?view=1", async () => {
    const b = await bill();
    const res = await get(b.slug, "?view=1");
    expect(res.headers.get("content-disposition")).toMatch(/^inline;/);
  });

  it("explains, as a page, that a bill with no report has none", async () => {
    const res = await get("no-such-bill");
    expect(res.status).toBe(404);
    expect(res.headers.get("content-type")).toMatch(/^text\/html/);
    const html = await res.text();
    expect(html).toContain("Report not found");
    expect(html).toContain("gazetted");
  });

  it("has no report for a draft bill, and says so rather than failing", async () => {
    const b = await bill();
    await db.bill.update({ where: { id: b.id }, data: { track: "draft" } });
    const res = await get(b.slug);
    expect(res.status).toBe(404);
    expect(await res.text()).toContain("Report not found");
  });

  it("answers a failed PDF render with a page naming the stage and a reference, not a bare 500", async () => {
    const b = await bill();
    pdf.fail = new Error("yoga layout unavailable");
    const res = await get(b.slug);
    expect(res.status).toBe(500);
    expect(res.headers.get("content-type")).toMatch(/^text\/html/);
    const html = await res.text();
    expect(html).toContain("The report could not be built");
    expect(html).toContain("build the PDF");
    expect(html).toMatch(/Reference: \S+/);
    expect(html).toContain(`/bills/${b.slug}`);
  });

  it("keeps the error itself for officials, and away from the public", async () => {
    const b = await bill();
    pdf.fail = new Error("yoga layout unavailable");

    const asPublic = await (await get(b.slug)).text();
    expect(asPublic).not.toContain("yoga layout unavailable");

    session.user = { id: (await user("citizen")).id, role: "citizen" };
    expect(await (await get(b.slug)).text()).not.toContain("yoga layout unavailable");

    session.user = { id: (await user("clerk")).id, role: "clerk" };
    expect(await (await get(b.slug)).text()).toContain("yoga layout unavailable");
  });

  it("strips a Ghana Card or phone number out of an error shown to an official", async () => {
    const b = await bill();
    pdf.fail = new Error("bad row for GHA-123456789-0 on 0244123456");
    session.user = { id: (await user("admin")).id, role: "admin" };
    const html = await (await get(b.slug)).text();
    expect(html).toContain("[ghana-card]");
    expect(html).toContain("[phone]");
    expect(html).not.toContain("GHA-123456789-0");
    expect(html).not.toContain("0244123456");
  });
});
