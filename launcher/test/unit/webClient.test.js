import { describe, expect, test } from "bun:test";
import { DEFAULT_CLIENT_URL, normalizeClientUrl, readClientUrl } from "../../web/src/lib/webClient.ts";

function stubStorage() {
  const store = new Map();
  globalThis.localStorage = {
    getItem: (key) => store.get(key) ?? null,
    setItem: (key, value) => store.set(key, String(value)),
    removeItem: (key) => store.delete(key),
  };
  return store;
}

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

  test("drops the old default but keeps a real saved address", () => {
    const store = stubStorage();
    store.set("oneclient.clientUrl.v1", "https://drpretzell.github.io/pretzel-client/client.html");
    expect(readClientUrl()).toBe(DEFAULT_CLIENT_URL);
    expect(store.has("oneclient.clientUrl.v1")).toBe(false);

    store.set("oneclient.clientUrl.v1", "https://example.com/game.html");
    expect(readClientUrl()).toBe("https://example.com/game.html");
    delete globalThis.localStorage;
  });
});
