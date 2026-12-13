import { describe, expect, it } from "vitest";
import { beforeSend, scrub } from "@/lib/monitoring";

describe("error monitoring scrubbing", () => {
  it("removes Ghana Card and phone numbers from messages", () => {
    expect(scrub("lookup GHA-123456789-0 for 0241234567 / +233241234567")).toBe("lookup [ghana-card] for [phone] / [phone]");
  });

  it("drops user, cookies, headers and bodies from events", () => {
    const event = beforeSend({
      type: undefined,
      message: "failed for 0201234567",
      user: { id: "u1", ip_address: "1.2.3.4" },
      request: { url: "/bills/x", cookies: { s: "1" }, headers: { a: "b" }, data: "{}", query_string: "q=1" },
      exception: { values: [{ type: "Error", value: "card GHA-000000000-1" }] },
    });
    expect(event.message).toBe("failed for [phone]");
    expect(event.user).toBeUndefined();
    expect(event.request).toEqual({ url: "/bills/x", query_string: "[filtered]" });
    expect(event.exception?.values?.[0].value).toBe("card [ghana-card]");
  });
});

describe("error monitoring data collection", () => {
  it("turns off every optional data category", async () => {
    const { dataCollection } = await import("@/lib/monitoring");
    expect(dataCollection).toMatchObject({
      userInfo: false,
      cookies: false,
      httpHeaders: { request: false, response: false },
      httpBodies: [],
      urlQueryParams: false,
      databaseQueryData: false,
      stackFrameVariables: false,
    });
  });
});
