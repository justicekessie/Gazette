import { afterEach, expect, it, vi } from "vitest";
import { consult } from "@/app/guide-actions";
import { currentUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { bill, reset, user } from "./fixtures";

const create = vi.hoisted(() => vi.fn());
vi.mock("@/lib/auth", () => ({ currentUser: vi.fn() }));
vi.mock("openai", () => ({ default: class { chat = { completions: { create } }; } }));

afterEach(() => { vi.unstubAllEnvs(); vi.clearAllMocks(); });

it("gates AI access and verifies quotes against the selected version and clause", async () => {
  await reset();
  const b = await bill();
  const clause = await db.clause.findFirstOrThrow({ where: { billId: b.id } });
  const q = { slug: b.slug, question: "Explain clause " + clause.num, version: b.currentVersion, audience: "Everyone" };
  vi.stubEnv("OPENAI_API_KEY", "test");
  vi.mocked(currentUser).mockResolvedValue(null);
  expect(await consult(q)).toBeNull();
  vi.mocked(currentUser).mockResolvedValue({ ...await user(), totpSecret: null, totpPendingSecret: null });
  expect(await consult({ ...q, version: "stale" })).toBeNull();
  expect(create).not.toHaveBeenCalled();
  const match = { num: clause.num, answer: "Test explanation", quote: clause.text };
  const items = [match, { ...match, quote: "Fabricated quotation" }, { ...match, num: 999 }];
  create.mockResolvedValue({ choices: [{ message: { content: JSON.stringify({ items }) } }] });
  expect(await consult(q)).toEqual([match]);
  expect(await consult({ ...q, clause: clause.key, question: "Improve this reason" })).toEqual([match]);
  expect(create.mock.calls[1][0].messages[0].content).toContain("Rewrite");
});
