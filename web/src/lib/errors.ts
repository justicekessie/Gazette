/** An expected failure with a message safe to show the user. */
export class DomainError extends Error {
  constructor(message: string, public code: "forbidden" | "invalid" | "not_found" | "conflict" | "rate_limited" = "invalid") {
    super(message);
    this.name = "DomainError";
  }
}

export type ActionResult<T = undefined> = { ok: true; data: T } | { ok: false; error: string };

export async function toResult<T>(fn: () => Promise<T>): Promise<ActionResult<T>> {
  try {
    return { ok: true, data: await fn() };
  } catch (e) {
    if (e instanceof DomainError) return { ok: false, error: e.message };
    console.error(e);
    return { ok: false, error: "Something went wrong. Please try again." };
  }
}
