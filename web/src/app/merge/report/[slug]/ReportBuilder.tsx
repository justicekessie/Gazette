"use client";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { DocEditor } from "@/components/DocEditor";
import { useToast } from "@/components/Toaster";
import { markReportReadyAction, saveReportAction } from "@/app/desk-actions";

export function ReportBuilder({ slug, initial, compiled, status, readyAt }: { slug: string; initial: string; compiled: string; status: string | null; readyAt: string | null }) {
  const router = useRouter(); const toast = useToast();
  const [body, setBody] = useState(initial);
  const [pending, start] = useTransition();
  const [error, setError] = useState("");
  const laid = status === "laid";
  const save = () => start(async () => { setError(""); const r = await saveReportAction(slug, body); if (!r.ok) return setError(r.error); toast("Draft saved", "check"); router.refresh(); });
  const ready = () => start(async () => { setError(""); const s = await saveReportAction(slug, body); if (!s.ok) return setError(s.error); const r = await markReportReadyAction(slug); if (!r.ok) return setError(r.error); toast("Ready to lay. The Clerk will lay it at a sitting.", "check"); router.refresh(); });
  return (
    <section>
      {error && <div className="err" role="alert">{error}</div>}
      <DocEditor title="Committee report" value={body} onChange={setBody} readOnly={laid} rows={24}
        templates={[{ name: "Rebuild from the record", body: compiled }]}
        signedOff={laid ? "Laid before the House" : status === "ready" && readyAt ? `Marked ready to lay on ${new Date(readyAt).toLocaleDateString("en-GB")}. Editing returns it to draft.` : null} />
      {!laid && (
        <div className="row" style={{ gap: 6, marginTop: 10 }}>
          <button className="btn" disabled={pending} onClick={save}>Save draft</button>
          {status !== "ready" && <button className="btn primary" disabled={pending} onClick={ready}>Sign off: ready to lay</button>}
        </div>
      )}
    </section>
  );
}
