/**
 * Friends for offline accounts.
 *
 * An offline client has no Minecraft session, so OneClient Plus cannot verify
 * it. This is a local list, one per registered offline account, kept in this
 * browser. It never contacts a server and has no live presence.
 */
const STORAGE_KEY = "oneclient.friends.local.v1";
const MAX_FRIENDS = 50;

export interface LocalFriend {
  name: string;
  addedAt: number;
}

type Book = Record<string, LocalFriend[]>;

function readAll(): Book {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    return parsed as Book;
  } catch {
    return {};
  }
}

function writeAll(book: Book) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(book));
  } catch {
    // Storage can be blocked; the in-memory list still works for this visit.
  }
  window.dispatchEvent(new Event("oneclient:social"));
}

export function listLocalFriends(accountId: string): LocalFriend[] {
  const list = readAll()[accountId];
  return Array.isArray(list) ? list.filter((entry) => entry && typeof entry.name === "string") : [];
}

export function addLocalFriend(accountId: string, name: string): LocalFriend[] {
  const clean = name.trim();
  if (!/^[A-Za-z0-9_]{1,16}$/.test(clean)) {
    throw new Error("Use a Minecraft name with 1 to 16 letters, numbers or underscores.");
  }
  const book = readAll();
  const current = listLocalFriends(accountId);
  if (current.some((entry) => entry.name.toLowerCase() === clean.toLowerCase())) {
    throw new Error(`${clean} is already on your friend list.`);
  }
  if (current.length >= MAX_FRIENDS) throw new Error("This local friend list is full.");
  const next = [...current, { name: clean, addedAt: Date.now() }];
  book[accountId] = next;
  writeAll(book);
  return next;
}

export function removeLocalFriend(accountId: string, name: string): LocalFriend[] {
  const book = readAll();
  const next = listLocalFriends(accountId).filter((entry) => entry.name !== name);
  book[accountId] = next;
  writeAll(book);
  return next;
}

/** Drop a removed account's list so it cannot outlive the account. */
export function clearLocalFriends(accountId: string) {
  const book = readAll();
  if (!(accountId in book)) return;
  delete book[accountId];
  writeAll(book);
}

/** Reset client data: no offline account should keep a friend list. */
export function clearAllLocalFriends() {
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Storage can be blocked; there is nothing else to clear.
  }
  try {
    window.dispatchEvent(new Event("oneclient:social"));
  } catch {
    // No window (tests); nothing listens anyway.
  }
}
