"use client";
import Link from "next/link";
import { useEffect, useState } from "react";

type Category = { key: string; label: string };
type Props = { enabled: boolean; publicKey: string | null; allCategories: Category[] };

/** base64url, as the browser's subscribe() wants the key. */
function toBytes(base64: string) {
  const pad = "=".repeat((4 - (base64.length % 4)) % 4);
  const raw = atob((base64 + pad).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from([...raw].map((c) => c.charCodeAt(0)));
}

/**
 * Notices on this device, for the one thing a closed tab cannot do: tell a reader that a bill they
 * follow has moved, or that its input window is about to close, while there is still time to speak.
 *
 * Per browser, not per account: a person may want notices on their own phone and not on the shared
 * computer at the library, so each device is asked and listed separately.
 */
export function PushSettings({ enabled, publicKey, allCategories }: Props) {
  const [state, setState] = useState<"checking" | "unsupported" | "off" | "on" | "blocked">("checking");
  const [cats, setCats] = useState<string[]>(allCategories.map((c) => c.key));
  const [saved, setSaved] = useState<string[]>(allCategories.map((c) => c.key));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [note, setNote] = useState("");

  useEffect(() => {
    if (!enabled) return;
    if (typeof window === "undefined" || !("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
      return setState("unsupported");
    }
    if (Notification.permission === "denied") return setState("blocked");
    (async () => {
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.getSubscription();
      if (!sub) return setState("off");
      setState("on");
      // What this browser is actually set to receive, which may differ from another of their devices.
      const res = await fetch(`/api/push/subscribe?endpoint=${encodeURIComponent(sub.endpoint)}`).catch(() => null);
      if (res?.ok) {
        const d = (await res.json()) as { categories?: string[] };
        if (d.categories) { setCats(d.categories); setSaved(d.categories); }
      }
    })().catch(() => setState("off"));
  }, [enabled]);

  async function turnOn() {
    setBusy(true); setError(""); setNote("");
    try {
      const permission = await Notification.requestPermission();
      if (permission !== "granted") { setState(permission === "denied" ? "blocked" : "off"); return; }
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: toBytes(publicKey!) });
      const res = await fetch("/api/push/subscribe", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ subscription: sub.toJSON() }),
      });
      if (!res.ok) { await sub.unsubscribe(); throw new Error(await res.text()); }
      setState("on");
      setNote("Notices are on for this device.");
    } catch (e) {
      setError(e instanceof Error && e.message ? e.message : "This device would not switch notices on.");
    } finally { setBusy(false); }
  }

  async function turnOff() {
    setBusy(true); setError(""); setNote("");
    try {
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.getSubscription();
      if (sub) {
        await fetch("/api/push/subscribe", {
          method: "DELETE", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ endpoint: sub.endpoint }),
        }).catch(() => {});
        await sub.unsubscribe();
      }
      setState("off");
      setNote("Notices are off for this device, and it has been forgotten.");
    } catch { setError("This device would not switch notices off."); }
    finally { setBusy(false); }
  }

  async function save() {
    setBusy(true); setError(""); setNote("");
    try {
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.getSubscription();
      if (!sub) return setState("off");
      const res = await fetch("/api/push/subscribe", {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ endpoint: sub.endpoint, categories: cats }),
      });
      if (!res.ok) throw new Error(await res.text());
      setSaved(cats);
      setNote("Saved for this device.");
    } catch { setError("That did not save."); }
    finally { setBusy(false); }
  }

  const dirty = cats.slice().sort().join() !== saved.slice().sort().join();

  return (
    <section id="push" className="card">
      <h2>Notices on this device</h2>
      {!enabled ? (
        <p className="muted" style={{ margin: 0 }}>Device notices are not switched on for this site yet. Your <Link href="/notifications">notifications</Link> are still here on the site.</p>
      ) : state === "unsupported" ? (
        <p className="muted" style={{ margin: 0 }}>This browser cannot show notices. Ghazette will still email you, text you, and keep your <Link href="/notifications">notifications</Link> here.</p>
      ) : state === "blocked" ? (
        <p className="muted" style={{ margin: 0 }}>You have blocked notices for Ghazette in this browser&rsquo;s own settings. Allow them there, then come back to this page.</p>
      ) : (
        <>
          {error && <div className="err" role="alert" style={{ marginBottom: 10 }}>{error}</div>}
          {note && <div role="status" className="muted" style={{ marginBottom: 10 }}>{note}</div>}
          <p className="muted" style={{ marginTop: 0 }}>
            Optional. Get a notice on this device when a bill you follow moves, someone replies to you, your proposal is
            decided, or public input is about to close &mdash; even when Ghazette is not open. Each device is asked
            separately, and nothing but the headline and a link is sent.
          </p>
          {state === "on" ? (
            <>
              <p><span className="pill green">On for this device</span></p>
              <fieldset style={{ border: 0, padding: 0, margin: "0 0 10px" }}>
                <legend className="muted" style={{ padding: 0, marginBottom: 6 }}>Tell me about</legend>
                {allCategories.map((c) => (
                  <label key={c.key} style={{ display: "flex", gap: 8, alignItems: "flex-start", marginTop: 6 }}>
                    <input type="checkbox" checked={cats.includes(c.key)} style={{ marginTop: 3 }}
                      onChange={(e) => setCats((xs) => (e.target.checked ? [...xs, c.key] : xs.filter((x) => x !== c.key)))} />
                    <span>{c.label}</span>
                  </label>
                ))}
              </fieldset>
              <div className="row" style={{ gap: 8 }}>
                <button className="btn primary sm" disabled={busy || !dirty} onClick={save}>Save</button>
                <button className="btn sm" disabled={busy} onClick={turnOff}>Turn off on this device</button>
              </div>
            </>
          ) : (
            <button className="btn primary sm" disabled={busy || state === "checking" || !publicKey} onClick={turnOn}>
              {busy ? "Asking…" : "Turn on notices for this device"}
            </button>
          )}
        </>
      )}
    </section>
  );
}
