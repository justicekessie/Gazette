import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "@/lib/db";
import { clauseSpeech } from "@/lib/ai/speech";
import { bill, reset, user } from "./fixtures";

/**
 * "Listen in English" reads a bill aloud with ElevenLabs. The words always come from the bill's
 * record here, never from the browser: the deployment's key must not become a text-to-speech
 * service anyone can post their own words to.
 */

const session = vi.hoisted(() => ({ user: null as { id: string; role: string } | null }));
vi.mock("@/lib/auth", () => ({ currentUser: async () => session.user }));

const { GET } = await import("@/app/bills/[slug]/speech/route");

const calls: { url: string; body: string }[] = [];
const fetchMock = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
  calls.push({ url: String(url), body: String(init?.body ?? "") });
  return new Response(new Uint8Array([0x49, 0x44, 0x33, 4, 0]), { status: 200, headers: { "Content-Type": "audio/mpeg" } });
});

const get = (slug: string, query: string) => GET(new Request(`https://example.test/bills/${slug}/speech${query}`), { params: Promise.resolve({ slug }) });

beforeEach(async () => {
  await reset();
  session.user = null;
  calls.length = 0;
  fetchMock.mockClear();
  process.env.ELEVENLABS_API_KEY = "test-key";
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => { delete process.env.ELEVENLABS_API_KEY; vi.unstubAllGlobals(); });

describe("reading a bill aloud", () => {
  it("reads the clause's own words from the record, and nothing the browser sent", async () => {
    const b = await bill();
    const res = await get(b.slug, "?clause=s1");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("audio/mpeg");
    expect(calls).toHaveLength(1);
    const sent = JSON.parse(calls[0].body).text as string;
    expect(sent).toContain("Clause 1. Duty to publish.");
    expect(sent).toContain("publish datasets within ninety days");
  });

  it("keeps the key on the server and sends it as ElevenLabs expects", async () => {
    const b = await bill();
    await get(b.slug, "?clause=s1");
    expect(calls[0].url).toMatch(/^https:\/\/api\.elevenlabs\.io\/v1\/text-to-speech\//);
    expect(calls[0].url).toContain("output_format=mp3_22050_32");
    expect(calls[0].body).not.toContain("test-key");
  });

  it("caches a clause, because its words do not change", async () => {
    const b = await bill();
    const cache = (await get(b.slug, "?clause=s1")).headers.get("cache-control") ?? "";
    expect(cache).toContain("public");
    expect(cache).toMatch(/s-maxage=\d{4,}/);
  });

  it("asks for a clause by name, and refuses anything else", async () => {
    const b = await bill();
    expect((await get(b.slug, "")).status).toBe(400);
    expect((await get(b.slug, "?clause=s99")).status).toBe(404);
    expect((await get("no-such-bill", "?clause=s1")).status).toBe(404);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("says it is not set up, rather than failing, when no key is set", async () => {
    delete process.env.ELEVENLABS_API_KEY;
    const b = await bill();
    const res = await get(b.slug, "?clause=s1");
    expect(res.status).toBe(503);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("does not read out a bill the reader may not see", async () => {
    const b = await bill();
    await db.bill.update({ where: { id: b.id }, data: { track: "draft", visibility: "private" } });
    expect((await get(b.slug, "?clause=s1")).status).toBe(404);
    session.user = { id: (await user()).id, role: "citizen" };
    expect((await get(b.slug, "?clause=s1")).status).toBe(404);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("passes a refusal from ElevenLabs on as a failure the player can fall back from", async () => {
    const b = await bill();
    fetchMock.mockResolvedValueOnce(new Response("quota exceeded", { status: 429 }));
    const res = await get(b.slug, "?clause=s1");
    expect(res.status).toBe(429);
    expect(await res.text()).not.toContain("quota exceeded"); // the reason goes to the log, not the reader
  });

  it("turns a bad key into 'not set up', so the page does not blame the reader", async () => {
    const b = await bill();
    fetchMock.mockResolvedValueOnce(new Response("unauthorized", { status: 401 }));
    expect((await get(b.slug, "?clause=s1")).status).toBe(503);
  });

  it("speaks subsection and paragraph markers instead of swallowing them", () => {
    const said = clauseSpeech({ num: 4, heading: "Fees", text: "(1) An institution may charge a fee. (a) The fee shall be reasonable." });
    expect(said).toContain("Clause 4. Fees.");
    expect(said).toContain("Subsection 1.");
    expect(said).toContain("Paragraph a.");
    expect(said).not.toContain("(1)");
  });
});
