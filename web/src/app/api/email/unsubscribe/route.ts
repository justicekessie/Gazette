import { unsubscribeByToken } from "@/lib/services/email";

export const dynamic = "force-dynamic";

/**
 * RFC 8058 one-click unsubscribe: mail apps POST here (body "List-Unsubscribe=One-Click") when the
 * person presses Unsubscribe next to the sender. A GET (someone opening the header link) goes to the
 * confirmation page instead, because link scanners send GETs on their own.
 */
export async function POST(req: Request) {
  const url = new URL(req.url);
  await unsubscribeByToken(url.searchParams.get("u") ?? "", url.searchParams.get("t") ?? "");
  // Always 200: the result is the same for the mail app, and it doesn't reveal whether the link was valid.
  return new Response("Unsubscribed", { status: 200 });
}

export async function GET(req: Request) {
  const url = new URL(req.url);
  return Response.redirect(new URL(`/email/unsubscribe${url.search}`, url), 303);
}
