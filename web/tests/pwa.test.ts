import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "@/lib/db";
import { bill, reset, user } from "./fixtures";
import manifest from "@/app/manifest";

/**
 * The parts that let a reader keep Ghazette on their home screen and read a bill with no signal.
 * A service worker is the one thing on the site that can serve a stale page, so what it may cache
 * is pinned down here rather than left to a reviewer to notice.
 */

const session = vi.hoisted(() => ({ user: null as { id: string } | null }));
vi.mock("@/lib/auth", () => ({ currentUser: async () => session.user }));
const { DELETE, GET, PATCH, POST } = await import("@/app/api/push/subscribe/route");
const { GET: snapshot } = await import("@/app/bills/[slug]/offline.json/route");

const sw = readFileSync(resolve(__dirname, "../public/sw.js"), "utf8");
const offlineHtml = readFileSync(resolve(__dirname, "../public/offline.html"), "utf8");
/** The worker's own rules, read from the file, so a change to either side fails here. */
const rule = (name: string) => {
  const m = sw.match(new RegExp(`^const ${name} = (/.*/);$`, "m"));
  if (!m) throw new Error(`${name} is not declared in sw.js`);
  return new RegExp(m[1].slice(1, m[1].lastIndexOf("/")));
};

describe("home screen and offline reading", () => {
  it("can be installed: a name, a scope, and the icon sizes Android and iOS ask for", () => {
    const m = manifest();
    expect(m.display).toBe("standalone");
    expect(m.start_url).toContain("/");
    expect(m.scope).toBe("/");
    const sizes = (m.icons ?? []).map((i) => i.sizes);
    expect(sizes).toEqual(expect.arrayContaining(["192x192", "512x512"]));
    // Android crops an icon to its own shape, so one must carry a safe margin.
    expect((m.icons ?? []).some((i) => i.purpose === "maskable")).toBe(true);
  });

  it("ships every icon the manifest promises", () => {
    for (const icon of manifest().icons ?? []) {
      const path = resolve(__dirname, "../public", icon.src.replace(/^\//, ""));
      expect(() => readFileSync(path), `${icon.src} is named in the manifest but not in public/`).not.toThrow();
    }
  });

  it("only offers shortcuts to pages that exist", () => {
    // /bills is only a [slug] folder: it has no page of its own, and the bill list is the home page.
    for (const s of manifest().shortcuts ?? []) {
      const dir = resolve(__dirname, "../src/app", s.url.replace(/^\//, ""));
      expect(() => readFileSync(resolve(dir, "page.tsx")), `${s.url} has no page`).not.toThrow();
    }
  });

  it("does not try to save pages, which cannot rehydrate without the network", () => {
    // A saved page renders for a moment and then asks for the code of its own routes, which is
    // exactly what is missing. Bills are saved as data and read by public/offline.html instead.
    expect(sw).not.toMatch(/caches\.open\(PAGES\)/);
    expect(sw).toContain("offline.json");
    // The reader must need nothing from the network: no framework, no imports, no fetches.
    expect(offlineHtml).not.toMatch(/<script[^>]+src=/);
    expect(offlineHtml).not.toMatch(/\bfetch\s*\(/);
    expect(offlineHtml).not.toMatch(/\bimport\s/);
  });

  it("answers at the bill's own address instead of redirecting, which would loop", () => {
    // /offline.html is itself a navigation: redirecting to it with no signal fails the same way.
    expect(sw).not.toMatch(/Response\.redirect/);
    expect(sw).toMatch(/caches\.match\("\/offline\.html"\)/);
    // So the reader has to work out which bill it is from the address it was served at.
    expect(offlineHtml).toMatch(/location\.pathname/);
  });

  it("always answers a request it took on, even when cache and network both fail", () => {
    // Resolving to nothing fails the whole page: that is what turned a missing chunk into an error
    // page where a bill was expected.
    expect(sw).toMatch(/return new Response\("", \{ status: 504/);
  });

  it("escapes a bill's wording before putting it in the page", () => {
    expect(offlineHtml).toMatch(/replace\(\/\[&<>"'\]\/g/);
    // Every place a bill's own text is written out goes through esc().
    for (const field of ["b.title", "b.summary", "b.sponsor", "c.heading"]) {
      expect(offlineHtml, `${field} is written out unescaped`).toContain(`esc(${field})`);
    }
  });

  it("never saves anything about a person, their input, or a signed-in view", () => {
    const priv = rule("PRIVATE");
    for (const path of ["/account", "/notifications", "/admin", "/dashboard", "/moderation", "/clerk", "/speaker", "/signin", "/signup", "/api/push/subscribe"]) {
      expect(priv.test(path), `${path} must never be cached`).toBe(true);
    }
  });

  it("saves a bill's own page, and nothing underneath it", () => {
    const bill = rule("BILL");
    expect(bill.test("/bills/coastal-protection")).toBe(true);
    // These show a person's own input or let them act, so a saved copy would mislead.
    for (const path of ["/bills/coastal-protection/themes", "/bills/coastal-protection/report", "/bills/coastal-protection/summaries", "/bills", "/bills/x/offline.json"]) {
      expect(bill.test(path), `${path} must not be saved as a bill`).toBe(false);
    }
  });

  it("asks the network first, so a bill is never read from a saved copy while online", () => {
    // What was saved is offered only from the catch of a failed fetch.
    expect(sw).toMatch(/const res = await fetch\(request\);[\s\S]*?\} catch \{/);
    expect(offlineHtml).toContain("You are offline. This is a copy saved on this device and may be out of date.");
  });

  it("drops what was saved at sign-out, because a phone may be shared", () => {
    // Which bills someone read is their business, and the next person to pick up the phone
    // must not be able to read it off the device.
    expect(sw).toContain('"forget-pages"');
    expect(sw).toMatch(/caches\.delete\(BILLS\)/);
    const bar = readFileSync(resolve(__dirname, "../src/components/TopBarClient.tsx"), "utf8");
    expect(bar).toContain('postMessage({ type: "forget-pages" })');
    expect(bar).toMatch(/action=\{signOut\}[^>]*onSubmit=\{forgetSavedPages\}/);
  });

  it("has a reader to fall back to, and saves it up front", () => {
    expect(sw).toContain('"/offline.html"');
    expect(sw).toMatch(/SHELL_FILES = \[[^\]]*"\/offline\.html"/);
  });
});

describe("registering a device for notices", () => {
  beforeEach(async () => {
    await reset();
    session.user = null;
    process.env.VAPID_PUBLIC_KEY = "test-public";
    process.env.VAPID_PRIVATE_KEY = "test-private";
  });

  const body = (b: unknown, method = "POST") =>
    new Request("https://example.test/api/push/subscribe", { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(b) });
  const good = { endpoint: "https://push.example.test/abc", keys: { p256dh: "p256", auth: "auth" } };

  it("will not register a device for someone who is not signed in", async () => {
    expect((await POST(body({ subscription: good }))).status).toBe(401);
    expect((await GET(new Request("https://example.test/api/push/subscribe?endpoint=x"))).status).toBe(401);
    expect((await DELETE(body({ endpoint: good.endpoint }, "DELETE"))).status).toBe(401);
    expect(await db.pushSubscription.count()).toBe(0);
  });

  it("registers the signed-in reader's browser", async () => {
    session.user = { id: (await user()).id };
    expect((await POST(body({ subscription: good }))).status).toBe(200);
    const row = await db.pushSubscription.findFirstOrThrow();
    expect(row.endpoint).toBe(good.endpoint);
    expect(row.userId).toBe(session.user.id);
  });

  it("refuses anything that is not a browser's own https push endpoint", async () => {
    session.user = { id: (await user()).id };
    for (const bad of [
      { subscription: { endpoint: "http://push.example.test/a", keys: good.keys } }, // not https
      { subscription: { endpoint: "not-a-url", keys: good.keys } },
      { subscription: { endpoint: good.endpoint } }, // no keys
      { subscription: { endpoint: good.endpoint, keys: { p256dh: 1, auth: 2 } } },
      { subscription: { endpoint: `https://push.example.test/${"x".repeat(1200)}`, keys: good.keys } },
      {},
    ]) {
      expect((await POST(body(bad))).status, JSON.stringify(bad).slice(0, 60)).toBe(400);
    }
    expect(await db.pushSubscription.count()).toBe(0);
  });

  it("says so plainly when no key pair is set, rather than failing", async () => {
    delete process.env.VAPID_PRIVATE_KEY;
    session.user = { id: (await user()).id };
    expect((await POST(body({ subscription: good }))).status).toBe(503);
  });

  it("lets a reader read and change only their own device", async () => {
    const mine = await user();
    const theirs = await user();
    await db.pushSubscription.create({ data: { userId: theirs.id, endpoint: good.endpoint, p256dh: "p", auth: "a" } });
    session.user = { id: mine.id };
    expect((await GET(new Request(`https://example.test/api/push/subscribe?endpoint=${encodeURIComponent(good.endpoint)}`))).status).toBe(404);
    expect((await PATCH(body({ endpoint: good.endpoint, categories: ["bills"] }, "PATCH"))).status).toBe(200);
    // The call succeeds but changes nothing that is not theirs.
    expect((await db.pushSubscription.findFirstOrThrow()).categories).toContain("replies");
  });

  it("forgets the browser when the reader turns notices off", async () => {
    session.user = { id: (await user()).id };
    await POST(body({ subscription: good }));
    expect((await DELETE(body({ endpoint: good.endpoint }, "DELETE"))).status).toBe(200);
    expect(await db.pushSubscription.count()).toBe(0);
  });
});

describe("the bill a reader saves for offline", () => {
  const get = (slug: string) => snapshot(new Request(`https://example.test/bills/${slug}/offline.json`), { params: Promise.resolve({ slug }) });

  beforeEach(async () => { await reset(); session.user = null; });

  it("carries the bill's wording, and nothing belonging to a person", async () => {
    const b = await bill();
    const res = await get(b.slug);
    expect(res.status).toBe(200);
    const d = await res.json();
    expect(d.title).toBe(b.title);
    expect(d.clauses).toHaveLength((await db.clause.count({ where: { billId: b.id } })));
    expect(d.clauses[0]).toHaveProperty("heading");
    expect(d.clauses[0]).toHaveProperty("text");
    // Nothing about anyone's participation is saved to the device. Checked on the shape of the
    // answer, not by searching its text: a bill may itself speak of a "reasonable fee" or of votes.
    const fields = (o: object): string[] => Object.entries(o).flatMap(([k, v]) =>
      [k, ...(v && typeof v === "object" ? fields(v as object) : [])]);
    const named = new Set(fields(d).map((f) => f.toLowerCase()));
    for (const key of ["votes", "proposals", "support", "reason", "userid", "ghanacardhash", "participants", "themes"]) {
      expect([...named], `${key} must not be saved for offline reading`).not.toContain(key);
    }
    expect([...named].filter((f) => f === "id")).toHaveLength(0); // no database ids leave the server
  });

  it("will not save a bill the reader may not see", async () => {
    const b = await bill();
    await db.bill.update({ where: { id: b.id }, data: { track: "draft", visibility: "private" } });
    expect((await get(b.slug)).status).toBe(404);
    session.user = { id: (await user()).id };
    expect((await get(b.slug)).status).toBe(404);
  });

  it("says nothing about a bill that does not exist", async () => {
    expect((await get("no-such-bill")).status).toBe(404);
  });

  it("is kept to the reader's own device, never a shared cache", async () => {
    const b = await bill();
    expect((await get(b.slug)).headers.get("cache-control")).toContain("private");
  });
});
