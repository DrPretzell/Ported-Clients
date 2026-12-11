import { useEffect, useState } from "react";

/**
 * OneClient's local launcher settings.
 *
 * Friends and requests arrive from the bridge's Plus endpoints (see plus.ts).
 * This module owns the toggles that the client menu and the wardrobe share.
 */
const SETTINGS_KEY = "oneclient.client.v1";

function read<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function write(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    window.dispatchEvent(new Event("oneclient:social"));
  } catch {
    // Storage is optional; the in-memory view still updates on reload.
  }
}

/** Client toggles surfaced by the in-client menu. */
export interface ClientSettings {
  spin: boolean;
}

const CLIENT_DEFAULTS: ClientSettings = { spin: true };

export function readClientSettings(): ClientSettings {
  return { ...CLIENT_DEFAULTS, ...read<Partial<ClientSettings>>(SETTINGS_KEY, {}) };
}

export function saveClientSettings(patch: Partial<ClientSettings>): ClientSettings {
  const next = { ...readClientSettings(), ...patch };
  write(SETTINGS_KEY, next);
  // One place notifies every subscribed panel, so a pause in the hub and the
  // menu's 3D Spin card can never disagree.
  window.dispatchEvent(new Event("oneclient:social"));
  return next;
}

/** Client settings, kept in sync with every other panel that writes them. */
export function useClientSettings(): ClientSettings {
  const [settings, setSettings] = useState(readClientSettings);
  useEffect(() => subscribeSocial(() => setSettings(readClientSettings())), []);
  return settings;
}

/** Components subscribe to this so a change in one panel updates the others. */
export function subscribeSocial(listener: () => void) {
  window.addEventListener("oneclient:social", listener);
  window.addEventListener("storage", listener);
  return () => {
    window.removeEventListener("oneclient:social", listener);
    window.removeEventListener("storage", listener);
  };
}
