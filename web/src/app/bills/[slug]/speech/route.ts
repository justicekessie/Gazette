import { currentUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { canSeeBill } from "@/lib/permissions";
import { SpeechError, clauseSpeech, speak, speechConfigured } from "@/lib/ai/speech";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

/**
 * One clause of a bill, read aloud (audio/mpeg), for "Listen in English".
 *
 * A clause at a time, not the whole bill: playback starts in a second or two, each answer is small
 * enough for a phone on mobile data, and each is cached, so the second reader of a clause costs
 * nothing. The words are read from the bill's record here; the browser sends only which clause it
 * wants, so this cannot be used to read out text of someone else's choosing.
 */
export async function GET(req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const key = new URL(req.url).searchParams.get("clause");
  if (!key) return new Response("Name the clause to read.", { status: 400 });
  if (!speechConfigured()) return new Response("Reading aloud is not set up on this server.", { status: 503 });

  const bill = await db.bill.findUnique({
    where: { slug },
    select: { id: true, track: true, visibility: true, currentVersion: true, clauses: { where: { key }, select: { num: true, heading: true, text: true } } },
  });
  if (!bill || !(await canSeeBill(await currentUser(), bill))) return new Response("Bill not found.", { status: 404 });
  const clause = bill.clauses[0];
  if (!clause) return new Response("Clause not found.", { status: 404 });

  try {
    const audio = await speak(clauseSpeech(clause), req.signal);
    return new Response(audio, {
      headers: {
        "Content-Type": "audio/mpeg",
        // The words of a published clause do not change, so this is worth keeping: an amendment
        // raises the bill's version, and the player asks for the new version's audio.
        "Cache-Control": "public, max-age=3600, s-maxage=86400, stale-while-revalidate=86400",
        "Content-Disposition": `inline; filename="${slug.replace(/[^a-z0-9-]/gi, "")}-${key.replace(/[^a-z0-9]/gi, "")}.mp3"`,
      },
    });
  } catch (e) {
    if (e instanceof DOMException && e.name === "AbortError") return new Response(null, { status: 499 });
    const status = e instanceof SpeechError ? e.status : 502;
    console.error(`[speech] failed to read clause ${key} of "${slug}"`, e);
    // The reader's player falls back to the device voice on any failure; the words go in the log only.
    return new Response("The reading voice is unavailable just now.", { status: status === 401 || status === 403 ? 503 : status });
  }
}
