"use client";
import { useEffect } from "react";

/**
 * Registers the service worker, which keeps a bill readable with no signal and delivers push
 * notices. Registered for everyone, signed in or not: offline reading is the part most readers
 * benefit from, and it asks for no permission. Notices are asked for separately, on the account
 * page, and only when the reader turns them on.
 */
export function ServiceWorker() {
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    // After the page has settled, so registering never competes with the first paint on a slow phone.
    const id = window.setTimeout(() => {
      navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch(() => { /* offline reading is a bonus, never a requirement */ });
    }, 1200);
    return () => window.clearTimeout(id);
  }, []);
  return null;
}
