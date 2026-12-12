import "server-only";
import { DomainError } from "../errors";
import { IMPORT_EXTENSIONS, IMPORT_MAX_BYTES } from "./types";

export type FileKind = "pdf" | "docx" | "markdown" | "text";

export interface ExtractedFile {
  kind: FileKind;
  text: string;
  /** Pages in a PDF, for warnings. */
  pages?: number;
  warnings: string[];
}

export function fileKind(name: string): FileKind {
  const ext = name.toLowerCase().match(/\.[a-z]+$/)?.[0] ?? "";
  if (!IMPORT_EXTENSIONS.includes(ext as (typeof IMPORT_EXTENSIONS)[number]))
    throw new DomainError(ext === ".doc" ? "Old Word files (.doc) cannot be read. Save the file as .docx in Word and upload that." : "Upload a PDF, Word (.docx), Markdown or text file.");
  return ext === ".pdf" ? "pdf" : ext === ".docx" ? "docx" : ext === ".txt" ? "text" : "markdown";
}

/** Reads the text out of an uploaded bill. Scanned PDFs come back with little or no text. */
export async function extractText(name: string, bytes: Uint8Array): Promise<ExtractedFile> {
  if (!bytes.byteLength) throw new DomainError("The file is empty.");
  if (bytes.byteLength > IMPORT_MAX_BYTES) throw new DomainError(`The file is too large. Upload a file under ${Math.round(IMPORT_MAX_BYTES / 1024 / 1024)} MB.`);
  const kind = fileKind(name);
  const warnings: string[] = [];

  if (kind === "pdf") {
    if (String.fromCharCode(...bytes.slice(0, 5)) !== "%PDF-") throw new DomainError("This file is not a valid PDF.");
    const { extractText: pdfText, getDocumentProxy } = await import("unpdf");
    try {
      const pdf = await getDocumentProxy(bytes.slice());
      const { totalPages, text } = await pdfText(pdf, { mergePages: false });
      const joined = text.map((t) => t.trim()).join("\n\n");
      const empty = text.filter((t) => t.trim().length < 20).length;
      if (empty) warnings.push(empty === totalPages ? "The PDF has no readable text; it may be a scan." : `${empty} of ${totalPages} pages had no readable text (they may be scanned images).`);
      return { kind, text: joined, pages: totalPages, warnings };
    } catch (e) {
      if (e instanceof Error && /password/i.test(e.message)) throw new DomainError("The PDF is password-protected. Remove the password and upload it again.");
      throw new DomainError("The PDF could not be read. Try saving it again, or paste the text instead.");
    }
  }

  if (kind === "docx") {
    const mammoth = await import("mammoth");
    try {
      const { value, messages } = await mammoth.extractRawText({ buffer: Buffer.from(bytes) });
      if (messages.some((m) => m.type === "error")) warnings.push("Parts of the Word file could not be read. Compare the result with the original.");
      return { kind, text: value, warnings };
    } catch {
      throw new DomainError("The Word file could not be read. Check it opens in Word and is saved as .docx.");
    }
  }

  const text = new TextDecoder("utf-8", { fatal: false }).decode(bytes).replace(/^﻿/, "");
  if (text.includes("\u0000")) throw new DomainError("This does not look like a text file.");
  return { kind, text, warnings };
}
