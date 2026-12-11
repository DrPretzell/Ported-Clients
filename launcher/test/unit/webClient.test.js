import { describe, expect, test } from "bun:test";
import { DEFAULT_CLIENT_URL, normalizeClientUrl } from "../../web/src/lib/webClient.ts";

describe("browser client address", () => {
  test("keeps a real http or https page", () => {
    expect(normalizeClientUrl("https://example.com/client.html")).toBe("https://example.com/client.html");
    expect(normalizeClientUrl("  http://127.0.0.1:8080/game/  ")).toBe("http://127.0.0.1:8080/game/");
  });

  test("rejects a scheme that is not the web", () => {
    expect(normalizeClientUrl("file:///C:/client.html")).toBe(DEFAULT_CLIENT_URL);
    expect(normalizeClientUrl("javascript:alert(1)")).toBe(DEFAULT_CLIENT_URL);
  });

  test("falls back when the address is empty or malformed", () => {
    expect(normalizeClientUrl("")).toBe(DEFAULT_CLIENT_URL);
    expect(normalizeClientUrl("not a url")).toBe(DEFAULT_CLIENT_URL);
    expect(normalizeClientUrl(null)).toBe(DEFAULT_CLIENT_URL);
  });
});
