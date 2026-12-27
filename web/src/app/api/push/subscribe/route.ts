import { currentUser } from "@/lib/auth";
import { pushConfigured, pushSubscriptionFor, removePushSubscription, savePushSubscription, setPushCategories } from "@/lib/services/push";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** A browser's own push endpoint. Checked so a malformed or foreign value is never stored. */
function reading(body: unknown) {
  const b = body as { subscription?: { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } }; old?: unknown };
  const s = b?.subscription;
  if (typeof s?.endpoint !== "string" || typeof s.keys?.p256dh !== "string" || typeof s.keys?.auth !== "string") return null;
  // Push endpoints are https URLs at the browser vendor's own service.
  let url: URL;
  try { url = new URL(s.endpoint); } catch { return null; }
  if (url.protocol !== "https:" || s.endpoint.length > 1000) return null;
  return {
    endpoint: s.endpoint,
    keys: { p256dh: s.keys.p256dh.slice(0, 200), auth: s.keys.auth.slice(0, 100) },
    old: typeof b.old === "string" ? b.old : null,
  };
}

/** What this browser is set to receive. Only ever answers about the reader's own subscriptions. */
export async function GET(req: Request) {
  const user = await currentUser();
  if (!user) return new Response("Sign in first.", { status: 401 });
  const endpoint = new URL(req.url).searchParams.get("endpoint");
  if (!endpoint) return new Response("Name the browser.", { status: 400 });
  const sub = await pushSubscriptionFor(user.id, endpoint);
  if (!sub) return new Response("Not found.", { status: 404 });
  return Response.json({ categories: sub.categories.split(",").filter(Boolean), since: sub.createdAt.toISOString() });
}

/** Remember that this browser may be sent notices for the person signed in on it. */
export async function POST(req: Request) {
  if (!pushConfigured()) return new Response("Push notices are not set up on this server.", { status: 503 });
  const user = await currentUser();
  if (!user) return new Response("Sign in first.", { status: 401 });
  const sub = reading(await req.json().catch(() => null));
  if (!sub) return new Response("That is not a push subscription.", { status: 400 });
  await savePushSubscription(user.id, sub, sub.old);
  return Response.json({ ok: true });
}

/** Change which kinds of notice this browser is sent. */
export async function PATCH(req: Request) {
  const user = await currentUser();
  if (!user) return new Response("Sign in first.", { status: 401 });
  const body = (await req.json().catch(() => null)) as { endpoint?: unknown; categories?: unknown } | null;
  if (typeof body?.endpoint !== "string" || !Array.isArray(body.categories)) return new Response("Name the browser and the categories.", { status: 400 });
  const kept = await setPushCategories(user.id, body.endpoint, body.categories.filter((c): c is string => typeof c === "string"));
  return Response.json({ categories: kept });
}

/** Stop sending to this browser. Called when the reader turns notices off. */
export async function DELETE(req: Request) {
  const user = await currentUser();
  if (!user) return new Response("Sign in first.", { status: 401 });
  const body = (await req.json().catch(() => null)) as { endpoint?: unknown } | null;
  if (typeof body?.endpoint !== "string") return new Response("Name the browser.", { status: 400 });
  await removePushSubscription(user.id, body.endpoint);
  return Response.json({ ok: true });
}
