/**
 * The browser client.
 *
 * The Rust launcher opens Minecraft in a desktop window. The browser port opens
 * the browser build instead: the client page runs the game in a tab.
 * The address is configurable so a local build works the same way.
 */

export const DEFAULT_CLIENT_URL = "https://drpretzell.github.io/Ported-Clients/client/client.html";

/** The old default. A saved copy must follow the default, not pin the old page. */
const LEGACY_CLIENT_URL = "https://drpretzell.github.io/pretzel-client/client.html";

const STORAGE_KEY = "oneclient.clientUrl.v1";

/** Only http(s) addresses open; anything else falls back to the shipped one. */
export function normalizeClientUrl(value: unknown): string {
  if (typeof value !== "string") return DEFAULT_CLIENT_URL;
  const text = value.trim();
  if (!text) return DEFAULT_CLIENT_URL;
  try {
    const url = new URL(text);
    if (url.protocol !== "http:" && url.protocol !== "https:") return DEFAULT_CLIENT_URL;
    return url.toString();
  } catch {
    return DEFAULT_CLIENT_URL;
  }
}

export function readClientUrl(): string {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved && normalizeClientUrl(saved) === LEGACY_CLIENT_URL) {
      localStorage.removeItem(STORAGE_KEY);
      return DEFAULT_CLIENT_URL;
    }
    return normalizeClientUrl(saved);
  } catch {
    return DEFAULT_CLIENT_URL;
  }
}

export function saveClientUrl(value: unknown): string {
  const url = normalizeClientUrl(value);
  try {
    if (url === DEFAULT_CLIENT_URL) localStorage.removeItem(STORAGE_KEY);
    else localStorage.setItem(STORAGE_KEY, url);
  } catch {
    // Storage can be blocked; the address still works for this page.
  }
  return url;
}

export function resetClientUrl(): string {
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Nothing to clear.
  }
  return DEFAULT_CLIENT_URL;
}

/** Open the game in a new browser tab; null means the browser blocked it. */
export function openWebClient(url: string = readClientUrl()): Window | null {
  const opened = window.open(normalizeClientUrl(url), "_blank");
  if (opened) {
    try {
      opened.opener = null;
    } catch {
      // A cross-origin window can refuse this; the tab is still open.
    }
  }
  return opened;
}
