import { NextResponse } from "next/server";
import { currentUser } from "@/lib/auth";
import { DomainError } from "@/lib/errors";
import { parseUpload } from "@/lib/import/parse";

/** Reading a long bill with the LLM can take a few minutes. */
export const maxDuration = 300;
export const dynamic = "force-dynamic";

/** POST a bill file (multipart field "file"); returns the parsed structure for review. Saves nothing. */
export async function POST(req: Request) {
  try {
    const user = await currentUser();
    if (!user) throw new DomainError("Please sign in with your Ghana Card first.", "forbidden");
    const form = await req.formData().catch(() => null);
    const file = form?.get("file");
    if (!(file instanceof File)) throw new DomainError("Choose a file to upload.");
    const parsed = await parseUpload(user, { name: file.name, bytes: new Uint8Array(await file.arrayBuffer()) });
    return NextResponse.json({ ok: true, data: parsed });
  } catch (e) {
    if (e instanceof DomainError) return NextResponse.json({ ok: false, error: e.message }, { status: e.code === "forbidden" ? 403 : 400 });
    console.error("Import failed", e);
    return NextResponse.json({ ok: false, error: "The file could not be read. Please try again." }, { status: 500 });
  }
}
