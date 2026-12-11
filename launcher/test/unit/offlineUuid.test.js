import { describe, expect, test } from "bun:test";
import { offlineUuid } from "../../web/src/lib/offline.ts";

describe("offline account UUID", () => {
  test("matches the reference OneClient and vanilla algorithm", () => {
    expect(offlineUuid("Notch")).toBe("b50ad385-829d-3141-a216-7e7d7539ba7f");
  });

  test("is stable, case-sensitive and sets UUID v3 bits", () => {
    const steve = offlineUuid("Steve");
    expect(offlineUuid("Steve")).toBe(steve);
    expect(offlineUuid("steve")).not.toBe(steve);
    expect(steve).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-3[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });
});
