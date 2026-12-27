import "server-only";

/**
 * Reading a bill aloud, with ElevenLabs (ELEVENLABS_API_KEY, set in the deployment's environment;
 * it never reaches the browser). Without a key the reader's own device voice is used instead, which
 * on most phones reads legal English poorly, so this is worth having.
 *
 * The text always comes from the bill's record on the server, never from the browser: the key must
 * not become a text-to-speech service anyone can post to.
 */

export function speechConfigured(): boolean {
  return !!process.env.ELEVENLABS_API_KEY;
}

/** George: British English, which is how Ghanaian statute is written and read. Override per deployment. */
export const SPEECH_VOICE = process.env.ELEVENLABS_VOICE_ID || "JBFqnCBsd6RMkjVDRZzb";
export const SPEECH_MODEL = process.env.ELEVENLABS_MODEL || "eleven_flash_v2_5";
/** 32 kbps mono: about 4 KB a second. Most readers are on mobile data, and this is speech, not music. */
const FORMAT = "mp3_22050_32";
/** Characters sent in one request. Well under the model's limit, and a clause this long is rare. */
export const SPEECH_MAX_CHARS = 9_000;

export class SpeechError extends Error {
  constructor(message: string, readonly status: number) { super(message); }
}

/** Says the words of one clause. Throws SpeechError so the route can tell "not set up" from "failed". */
export async function speak(text: string, signal?: AbortSignal): Promise<ArrayBuffer> {
  const key = process.env.ELEVENLABS_API_KEY;
  if (!key) throw new SpeechError("Reading aloud is not set up on this server (ELEVENLABS_API_KEY).", 503);
  const res = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(SPEECH_VOICE)}?output_format=${FORMAT}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "xi-api-key": key },
    body: JSON.stringify({ text: text.slice(0, SPEECH_MAX_CHARS), model_id: SPEECH_MODEL }),
    signal,
  });
  if (!res.ok) {
    // The body carries the reason (a bad voice id, no quota left, a key without the right permission).
    const detail = await res.text().catch(() => "");
    throw new SpeechError(`ElevenLabs refused the request (${res.status})${detail ? `: ${detail.slice(0, 300)}` : ""}`, res.status);
  }
  return res.arrayBuffer();
}

/**
 * What the reader hears for one clause: its number, its heading, then its words. Subsection markers
 * are spoken, so "(1)" does not come out as a pause.
 */
export function clauseSpeech(c: { num: number; heading: string; text: string }): string {
  const said = c.text
    .replace(/\(([0-9]+)\)/g, " Subsection $1. ")
    .replace(/\(([a-z])\)/g, " Paragraph $1. ")
    .replace(/\s+/g, " ")
    .trim();
  return `Clause ${c.num}. ${c.heading}. ${said}`;
}
