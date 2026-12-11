import { useEffect, useState } from "react";

/**
 * Launcher notifications for the browser.
 *
 * The native client writes these from a service-wide event bus: installs,
 * updates, login reminders and friend requests. This port keeps the same list
 * in localStorage so a reload does not lose the last notice, and every toast
 * also lands here. Friend requests are added by the Friends panel when Plus is
 * connected.
 */
export type NotificationKind = "info" | "success" | "error" | "friend" | "launcher";

export interface AppNotification {
  id: string;
  kind: NotificationKind;
  title: string;
  body?: string;
  at: number;
  read: boolean;
}

const STORAGE_KEY = "oneclient.notifications.v1";
const EVENT = "oneclient:notifications";
const LIMIT = 50;

function read(): AppNotification[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((entry): entry is Partial<AppNotification> => Boolean(entry) && typeof entry === "object")
      .filter((entry) => typeof entry.id === "string" && typeof entry.title === "string")
      .map((entry): AppNotification => {
        const kind: NotificationKind =
          entry.kind === "success" ||
          entry.kind === "error" ||
          entry.kind === "friend" ||
          entry.kind === "launcher"
            ? entry.kind
            : "info";
        return {
          id: String(entry.id),
          kind,
          title: String(entry.title),
          body: typeof entry.body === "string" ? entry.body : undefined,
          at: Number(entry.at) || Date.now(),
          read: Boolean(entry.read),
        };
      })
      .slice(0, LIMIT);
  } catch {
    return [];
  }
}

let items = read();
const listeners = new Set<() => void>();

function emit() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(items));
  } catch {
    // Storage can be blocked; the list still works for this page.
  }
  window.dispatchEvent(new Event(EVENT));
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  const onStorage = (event: StorageEvent) => {
    if (event.key !== STORAGE_KEY) return;
    // Another tab wrote the list; adopt it before telling this panel to render.
    items = read();
    listener();
  };
  window.addEventListener(EVENT, listener);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(EVENT, listener);
    window.removeEventListener("storage", onStorage);
  };
}

export function pushNotification(input: {
  id?: string;
  kind?: NotificationKind;
  title: string;
  body?: string;
  at?: number;
}) {
  const id = input.id ?? crypto.randomUUID();
  // Polling the friend list must not add the same request on every pass, and
  // it must not make a read notice unread again.
  if (items.some((item) => item.id === id)) return;
  items = [
    {
      id,
      kind: input.kind ?? "info",
      title: input.title,
      body: input.body,
      at: input.at ?? Date.now(),
      read: false,
    },
    ...items,
  ].slice(0, LIMIT);
  emit();
}

export function markAllRead() {
  if (!items.some((item) => !item.read)) return;
  items = items.map((item) => ({ ...item, read: true }));
  emit();
}

export function clearNotifications() {
  if (!items.length) return;
  items = [];
  emit();
}

/** Drop friend notices when a Microsoft session ends; they belong to it. */
export function clearFriendNotifications() {
  const next = items.filter((item) => item.kind !== "friend");
  if (next.length === items.length) return;
  items = next;
  emit();
}

export function useNotifications(): AppNotification[] {
  const [list, setList] = useState(items);
  useEffect(() => {
    setList(items);
    return subscribe(() => setList(items));
  }, []);
  return list;
}
