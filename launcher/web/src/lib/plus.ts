/**
 * OneClient Plus social state for the browser.
 *
 * The bridge holds the short-lived Plus token and only accepts the Microsoft
 * session id. This module owns one shared connection per Microsoft account so
 * the Friends panel and the notification bell see the same roster, and so the
 * bell keeps receiving requests while Friends is closed.
 */
import { useEffect, useSyncExternalStore } from "react";
import { bridgeRequest } from "./bridge";
import { pushNotification } from "./notifications";
import type { MicrosoftAccount } from "./types";

export interface PlusStatus {
  connected: boolean;
  username?: string;
}

export interface PlusFriend {
  player: string;
  username: string;
  online: boolean;
  kind: "friend" | "best_friend";
  since?: string;
}

export interface PlusRequest {
  id: number;
  player: string;
  username: string;
  createdAt?: string;
}

export interface PlusRequests {
  incoming: PlusRequest[];
  outgoing: PlusRequest[];
}

export interface PlusSnapshot {
  sessionId: string | null;
  status: PlusStatus | null;
  friends: PlusFriend[];
  requests: PlusRequests;
  loading: boolean;
  busy: boolean;
  error: string;
}

export const TERMS_URL = "https://polyfrost.org/legal/terms";
export const PRIVACY_URL = "https://polyfrost.org/legal/privacy";

const CONSENT_KEY = "oneclient.plus.consent.v1";
const AUTO_KEY = "oneclient.plus.auto.v1";
const POLL_MS = 20_000;

const plus = {
  status: (sessionId: string) =>
    bridgeRequest<PlusStatus>(`/api/plus/status?sessionId=${encodeURIComponent(sessionId)}`),

  connect: (sessionId: string, consent: boolean) =>
    bridgeRequest<PlusStatus>("/api/plus/connect", {
      method: "POST",
      body: { sessionId, consent },
    }),

  disconnect: (sessionId: string) =>
    bridgeRequest<PlusStatus>("/api/plus/disconnect", {
      method: "POST",
      body: { sessionId },
    }),

  friends: (sessionId: string) =>
    bridgeRequest<{ friends: PlusFriend[] }>(
      `/api/plus/friends?sessionId=${encodeURIComponent(sessionId)}`,
    ).then((data) => data.friends ?? []),

  requests: (sessionId: string) =>
    bridgeRequest<PlusRequests>(
      `/api/plus/requests?sessionId=${encodeURIComponent(sessionId)}`,
    ).then((data) => ({
      incoming: data.incoming ?? [],
      outgoing: data.outgoing ?? [],
    })),

  sendRequest: (sessionId: string, username: string) =>
    bridgeRequest<{ request: PlusRequest | null }>("/api/plus/requests", {
      method: "POST",
      body: { sessionId, username },
    }),

  respond: (sessionId: string, requestId: number, action: "accept" | "decline") =>
    bridgeRequest<{ ok: boolean }>("/api/plus/requests/respond", {
      method: "POST",
      body: { sessionId, requestId, action },
    }),
};

function emptyRequests(): PlusRequests {
  return { incoming: [], outgoing: [] };
}

const EMPTY: PlusSnapshot = {
  sessionId: null,
  status: null,
  friends: [],
  requests: emptyRequests(),
  loading: false,
  busy: false,
  error: "",
};

function message(cause: unknown): string {
  return cause instanceof Error ? cause.message : "Something went wrong.";
}

function readFlag(key: string): boolean {
  try {
    return localStorage.getItem(key) === "1";
  } catch {
    return false;
  }
}

function setFlag(key: string, on: boolean) {
  try {
    if (on) localStorage.setItem(key, "1");
    else localStorage.removeItem(key);
  } catch {
    // Consent is still valid for this page when storage is blocked.
  }
}

export function hasPlusConsent(): boolean {
  return readFlag(CONSENT_KEY);
}

function autoConnectEnabled(): boolean {
  return readFlag(AUTO_KEY);
}

function requestTime(value?: string): number {
  const parsed = value ? Date.parse(value) : NaN;
  return Number.isFinite(parsed) ? parsed : Date.now();
}

function notifyRequests(incoming: PlusRequest[]) {
  for (const request of incoming) {
    pushNotification({
      id: `plus-friend-request-${request.id}`,
      kind: "friend",
      title: "Friend request",
      body: `${request.username} wants to be your friend on OneClient.`,
      at: requestTime(request.createdAt),
    });
  }
}

let snapshot: PlusSnapshot = EMPTY;
const listeners = new Set<() => void>();
let activeSession: string | null = null;
const attached = new Map<string, number>();
let pollTimer: number | null = null;
let loadPromise: Promise<void> | null = null;
let bootGeneration = 0;

function emit(patch: Partial<PlusSnapshot>) {
  snapshot = { ...snapshot, ...patch };
  for (const listener of listeners) listener();
}

function subscribeStore(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function stopPolling() {
  if (pollTimer !== null) {
    window.clearInterval(pollTimer);
    pollTimer = null;
  }
}

function startPolling(sessionId: string) {
  stopPolling();
  pollTimer = window.setInterval(() => {
    void load(sessionId, true);
  }, POLL_MS);
}

async function load(sessionId: string, quiet = false): Promise<void> {
  if (sessionId !== activeSession || !snapshot.status?.connected) return;
  if (loadPromise) return loadPromise;
  if (!quiet) emit({ loading: true });

  const pending = (async () => {
    try {
      const [friends, requests] = await Promise.all([
        plus.friends(sessionId),
        plus.requests(sessionId),
      ]);
      if (sessionId !== activeSession) return;
      emit({
        friends: [...friends].sort(
          (a, b) => Number(b.online) - Number(a.online) || a.username.localeCompare(b.username),
        ),
        requests,
        loading: false,
        error: "",
      });
      notifyRequests(requests.incoming);
    } catch (cause) {
      if (sessionId !== activeSession) return;
      // A background poll should not replace a working roster with an error on
      // one dropped request. A manual refresh should say what failed.
      const hasData = snapshot.friends.length > 0 || snapshot.requests.incoming.length > 0;
      emit({ loading: false, ...(quiet && hasData ? {} : { error: message(cause) }) });
    }
  })();

  loadPromise = pending;
  void pending.finally(() => {
    if (loadPromise === pending) loadPromise = null;
  });
  return pending;
}

async function boot(account: MicrosoftAccount) {
  const sessionId = account.id;
  const generation = ++bootGeneration;
  stopPolling();
  loadPromise = null;
  emit({
    sessionId,
    status: null,
    friends: [],
    requests: emptyRequests(),
    loading: false,
    busy: false,
    error: "",
  });

  try {
    const status = await plus.status(sessionId);
    if (generation !== bootGeneration || activeSession !== sessionId) return;
    emit({ status });
    if (status.connected) {
      void load(sessionId);
      startPolling(sessionId);
      return;
    }

    // Consent is only given in the Friends panel. After that, a reload or a
    // bridge restart reconnects quietly so requests still reach the bell.
    if (!autoConnectEnabled()) return;
    emit({ busy: true });
    try {
      const next = await plus.connect(sessionId, true);
      if (generation !== bootGeneration || activeSession !== sessionId) return;
      setFlag(CONSENT_KEY, true);
      emit({ status: next, busy: false, error: "" });
      void load(sessionId);
      startPolling(sessionId);
    } catch (cause) {
      if (generation === bootGeneration && activeSession === sessionId) {
        emit({ busy: false, error: message(cause) });
      }
    }
  } catch (cause) {
    if (generation === bootGeneration && activeSession === sessionId) {
      emit({ status: { connected: false }, busy: false, error: message(cause) });
    }
  }
}

function attach(account: MicrosoftAccount): () => void {
  const sessionId = account.id;
  if (activeSession !== sessionId) {
    activeSession = sessionId;
    void boot(account);
  }
  attached.set(sessionId, (attached.get(sessionId) ?? 0) + 1);

  let released = false;
  return () => {
    if (released) return;
    released = true;
    const count = (attached.get(sessionId) ?? 1) - 1;
    if (count > 0) {
      attached.set(sessionId, count);
      return;
    }
    attached.delete(sessionId);
    if (activeSession !== sessionId) return;
    stopPolling();
    bootGeneration += 1;
    activeSession = null;
    loadPromise = null;
    emit({
      sessionId: null,
      status: null,
      friends: [],
      requests: emptyRequests(),
      loading: false,
      busy: false,
      error: "",
    });
  };
}

/** Shared status and roster; safe to use from the navbar and the Friends panel. */
export function usePlusSocial(account: MicrosoftAccount | null): PlusSnapshot {
  useEffect(() => {
    if (!account) return;
    return attach(account);
    // The session id owns the connection; a renamed profile is the same login.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [account?.id]);
  return useSyncExternalStore(
    subscribeStore,
    () => snapshot,
    () => snapshot,
  );
}

export async function connectPlus(account: MicrosoftAccount): Promise<PlusStatus> {
  const sessionId = account.id;
  emit({ busy: true, error: "" });
  try {
    const status = await plus.connect(sessionId, true);
    setFlag(CONSENT_KEY, true);
    setFlag(AUTO_KEY, true);
    if (activeSession === sessionId) {
      emit({ status, busy: false, error: "" });
      void load(sessionId);
      startPolling(sessionId);
    }
    return status;
  } catch (cause) {
    if (activeSession === sessionId) emit({ busy: false, error: message(cause) });
    throw cause;
  }
}

export async function disconnectPlus(account: MicrosoftAccount): Promise<void> {
  const sessionId = account.id;
  emit({ busy: true, error: "" });
  try {
    await plus.disconnect(sessionId);
    // An explicit disconnect is remembered: a reload must not reconnect
    // against the user's choice. The terms acceptance stays.
    setFlag(AUTO_KEY, false);
    if (activeSession === sessionId) {
      stopPolling();
      loadPromise = null;
      emit({
        status: { connected: false },
        friends: [],
        requests: emptyRequests(),
        loading: false,
        busy: false,
        error: "",
      });
    }
  } catch (cause) {
    if (activeSession === sessionId) emit({ busy: false, error: message(cause) });
    throw cause;
  }
}

export function refreshPlus(): Promise<void> {
  const sessionId = activeSession;
  return sessionId ? load(sessionId) : Promise.resolve();
}

async function refreshAfterMutation(sessionId: string) {
  // A poll that started before the mutation can return the old roster. Let it
  // finish, then take one fresh read so the panel does not show a stale row.
  if (loadPromise) await loadPromise;
  await load(sessionId, true);
}

export async function sendPlusRequest(account: MicrosoftAccount, username: string) {
  const result = await plus.sendRequest(account.id, username);
  await refreshAfterMutation(account.id);
  return result;
}

export async function respondPlus(
  account: MicrosoftAccount,
  requestId: number,
  action: "accept" | "decline",
): Promise<void> {
  await plus.respond(account.id, requestId, action);
  await refreshAfterMutation(account.id);
}
