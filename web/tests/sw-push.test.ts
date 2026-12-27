import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it, vi } from "vitest";
import vm from "node:vm";

/**
 * The service worker's own push handling, run in a stand-in for a worker's global scope. It decides
 * what a reader actually sees on their phone, and it cannot be reached by the app's tests, so it is
 * loaded and its events dispatched here.
 */

function loadWorker() {
  const listeners = new Map<string, (e: unknown) => void>();
  const shown: { title: string; options: Record<string, unknown> }[] = [];
  const opened: string[] = [];
  const focused: string[] = [];
  const navigated: string[] = [];
  const waits: Promise<unknown>[] = [];
  const clients: { url: string; focus: () => Promise<void>; navigate: (u: string) => Promise<void> }[] = [];

  const scope = {
    self: null as unknown,
    caches: { open: async () => ({ addAll: async () => {}, add: async () => {}, delete: async () => true, put: async () => {}, keys: async () => [] }), keys: async () => [], delete: async () => true, match: async () => undefined },
    fetch: async () => new Response("", { status: 200 }),
    Response,
    URL,
    console,
  };
  scope.self = {
    addEventListener: (type: string, fn: (e: unknown) => void) => listeners.set(type, fn),
    location: { origin: "https://ghazette.test" },
    skipWaiting: async () => {},
    registration: {
      showNotification: async (title: string, options: Record<string, unknown>) => { shown.push({ title, options }); },
      pushManager: { subscribe: async () => ({ toJSON: () => ({ endpoint: "https://push.test/new", keys: { p256dh: "p", auth: "a" } }) }) },
    },
    clients: {
      claim: async () => {},
      matchAll: async () => clients,
      openWindow: async (u: string) => { opened.push(u); },
    },
  };
  vm.createContext(scope);
  vm.runInContext(readFileSync(resolve(__dirname, "../public/sw.js"), "utf8"), scope);

  const fire = async (type: string, event: Record<string, unknown>) => {
    const fn = listeners.get(type);
    if (!fn) throw new Error(`sw.js registers no ${type} listener`);
    fn({ waitUntil: (p: Promise<unknown>) => waits.push(p), ...event });
    await Promise.all(waits.splice(0));
  };
  const addClient = (url: string) => {
    clients.push({ url, focus: async () => { focused.push(url); }, navigate: async (u: string) => { navigated.push(u); } });
  };
  return { fire, shown, opened, focused, navigated, addClient };
}

describe("what a push actually shows the reader", () => {
  it("shows the headline and body it was sent, with Ghazette's icon", async () => {
    const w = loadWorker();
    await w.fire("push", { data: { json: () => ({ title: "Coastal Protection Bill moved", body: "Now at committee stage.", link: "/bills/coastal-protection", tag: "bill_updated" }) } });
    expect(w.shown).toHaveLength(1);
    expect(w.shown[0].title).toBe("Coastal Protection Bill moved");
    expect(w.shown[0].options.body).toBe("Now at committee stage.");
    expect(w.shown[0].options.icon).toBe("/icon-192.png");
    expect(w.shown[0].options.data).toEqual({ link: "/bills/coastal-protection" });
  });

  it("still shows something when the push carries no readable body", async () => {
    const w = loadWorker();
    // A browser may wake the worker with an empty or unreadable push; it must not throw, because a
    // worker that throws here shows the browser's own "this site has been updated" notice instead.
    await w.fire("push", { data: { json: () => { throw new Error("not json"); } } });
    expect(w.shown).toHaveLength(1);
    expect(w.shown[0].title).toBe("Ghazette");
    await w.fire("push", {});
    expect(w.shown).toHaveLength(2);
  });

  it("replaces an earlier notice about the same thing instead of stacking them up", async () => {
    const w = loadWorker();
    await w.fire("push", { data: { json: () => ({ title: "a", body: "b", link: "/x", tag: "input_closing" }) } });
    expect(w.shown[0].options.tag).toBe("input_closing");
    expect(w.shown[0].options.renotify).toBe(true);
  });

  it("opens the bill it is about in a tab that is already open", async () => {
    const w = loadWorker();
    w.addClient("https://ghazette.test/");
    let closed = false;
    await w.fire("notificationclick", {
      notification: { close: () => { closed = true; }, data: { link: "/bills/coastal-protection" } },
    });
    expect(closed).toBe(true);
    expect(w.focused).toEqual(["https://ghazette.test/"]);
    expect(w.navigated).toEqual(["/bills/coastal-protection"]);
    expect(w.opened).toEqual([]);
  });

  it("opens a new window when Ghazette is not open", async () => {
    const w = loadWorker();
    await w.fire("notificationclick", { notification: { close: () => {}, data: { link: "/bills/x" } } });
    expect(w.opened).toEqual(["/bills/x"]);
  });

  it("falls back to the notifications page when a notice carries no link", async () => {
    const w = loadWorker();
    await w.fire("notificationclick", { notification: { close: () => {}, data: {} } });
    expect(w.opened).toEqual(["/notifications"]);
  });
});
