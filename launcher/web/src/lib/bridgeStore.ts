import { useSyncExternalStore } from "react";
import { bridge } from "./bridge";
import { setRemoteAccounts } from "./store";
import type { Health } from "./types";

export type BridgeStatus = "connecting" | "online" | "offline";

interface BridgeSnapshot {
  health: Health | null;
  status: BridgeStatus;
  error: string;
  probed: boolean;
}

let health: Health | null = null;
let status: BridgeStatus = "connecting";
let error = "";
let probed = false;

const listeners = new Set<() => void>();
let snapshot: BridgeSnapshot = { health, status, error, probed };

function emit() {
  snapshot = { health, status, error, probed };
  for (const listener of listeners) listener();
}

export async function refreshHealth(): Promise<void> {
  try {
    const next = await bridge.health();
    health = next;
    status = "online";
    error = "";
    probed = true;
    setRemoteAccounts(next.accounts ?? []);
  } catch (cause) {
    health = null;
    status = "offline";
    error = cause instanceof Error ? cause.message : String(cause);
    probed = true;
  }
  emit();
}

export function useBridge() {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => snapshot,
    () => snapshot,
  );
}

export function bridgeHome(): string {
  return health?.home ?? "";
}
