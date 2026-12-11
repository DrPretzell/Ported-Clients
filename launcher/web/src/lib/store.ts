/**
 * The client's own state.
 *
 * Everything here survives a reload in localStorage and works with no network:
 * registered offline accounts, instance definitions, saved servers and settings.
 * Microsoft sessions are the only remote piece; they live in the bridge and are
 * merged in as a second list.
 *
 * Accounts are login-gated. An offline account is created with a username, an
 * email and a password; only a salted PBKDF2 hash is stored. The active account
 * and this tab's login are separate, so reloading a tab keeps the session while
 * a new tab has to log in again.
 */
import { useSyncExternalStore } from "react";
import { clearAllLocalFriends, clearLocalFriends } from "./localFriends";
import { clearNotifications } from "./notifications";
import { hashPassword, verifyPassword } from "./passwords";
import { offlineUuid } from "./offline";
import { gameVersionId } from "./versionLabel";
import type {
  Account,
  AccountRef,
  Instance,
  MicrosoftAccount,
  OfflineAccount,
  PersistedState,
  ServerEntry,
  Settings,
} from "./types";

const STORAGE_KEY = "oneclient.web.v1";
const LEGACY_STORAGE_KEY = "pretzel.client.v1";
const SESSION_KEY = "oneclient.session.v1";

function validUuid(value: unknown): string | null {
  const clean = String(value ?? "").replace(/-/g, "").toLowerCase();
  if (!/^[0-9a-f]{32}$/.test(clean)) return null;
  return `${clean.slice(0, 8)}-${clean.slice(8, 12)}-${clean.slice(12, 16)}-${clean.slice(16, 20)}-${clean.slice(20)}`;
}

function defaultSettings(): Settings {
  return {
    offlineMode: false,
    defaultMemoryMb: 4096,
    javaPath: "",
    reduceMotion: false,
  };
}

function freshState(): PersistedState {
  return {
    version: 2,
    accounts: [],
    active: null,
    instances: [],
    servers: [],
    settings: defaultSettings(),
  };
}

/**
 * Version 1 had no login. Its accounts had no password, so they cannot be used
 * with the login screen. Drop them once, keep versions and settings.
 */
function sanitize(raw: unknown): PersistedState {
  if (!raw || typeof raw !== "object") return freshState();
  const parsed = raw as Partial<PersistedState>;
  const schema = Number(parsed.version) || 1;

  const accounts: OfflineAccount[] =
    schema >= 2 && Array.isArray(parsed.accounts)
      ? parsed.accounts
          .filter(
            (entry): entry is OfflineAccount =>
              Boolean(entry) &&
              entry.kind === "offline" &&
              Boolean(entry.id) &&
              typeof entry.passwordHash === "string" &&
              Boolean(entry.passwordHash) &&
              typeof entry.passwordSalt === "string" &&
              Boolean(entry.passwordSalt),
          )
          .map((entry) => {
            const name = String(entry.name || "Player").slice(0, 16);
            return {
              id: String(entry.id),
              kind: "offline" as const,
              name,
              uuid: validUuid(entry.uuid) ?? offlineUuid(name),
              email: String(entry.email ?? "").slice(0, 160),
              passwordHash: String(entry.passwordHash),
              passwordSalt: String(entry.passwordSalt),
              createdAt: Number(entry.createdAt ?? Date.now()),
            };
          })
      : [];

  const instances: Instance[] = Array.isArray(parsed.instances)
    ? parsed.instances
        .filter((entry): entry is Instance => Boolean(entry) && Boolean(entry.id) && Boolean(entry.versionId))
        .map((entry) => ({
          id: String(entry.id),
          name: String(entry.name || entry.versionId),
          // Discovery reads the version folder's id, which can still carry the
          // loader build (`1.21.6-fabric0.20.1`). Keep the game version here and
          // the loader in its own fields, so no screen shows "Fabric" twice.
          versionId: gameVersionId(String(entry.versionId)),
          loader: entry.loader === "fabric" ? "fabric" : "vanilla",
          loaderVersion: String(entry.loaderVersion ?? ""),
          platformId: String(entry.platformId || "windows-x64"),
          memoryMb: Number(entry.memoryMb) || 4096,
          createdAt: Number(entry.createdAt ?? Date.now()),
          lastPlayed: entry.lastPlayed ? Number(entry.lastPlayed) : undefined,
          width: Number(entry.width) || 854,
          height: Number(entry.height) || 480,
          fullscreen: Boolean(entry.fullscreen),
          jvmArgs: String(entry.jvmArgs ?? ""),
          gameArgs: String(entry.gameArgs ?? ""),
          javaPath: String(entry.javaPath ?? ""),
        }))
    : [];

  const servers: ServerEntry[] = Array.isArray(parsed.servers)
    ? parsed.servers
        .filter((entry): entry is ServerEntry => Boolean(entry) && Boolean(entry.address))
        .map((entry) => ({
          id: String(entry.id || crypto.randomUUID()),
          name: String(entry.name || entry.address),
          address: String(entry.address),
          edition: entry.edition === "java" ? "java" : "web",
          note: String(entry.note ?? ""),
          createdAt: Number(entry.createdAt ?? Date.now()),
        }))
    : [];

  const settings: Settings = {
    ...defaultSettings(),
    ...(parsed.settings && typeof parsed.settings === "object" ? parsed.settings : {}),
  };

  let active = parsed.active && typeof parsed.active === "object" ? parsed.active : null;
  if (active?.kind === "offline" && !accounts.some((account) => account.id === active?.id)) active = null;
  if (active?.kind !== "offline" && active?.kind !== "microsoft") active = null;
  // A version-1 client had no login gate. Do not carry a pre-redesign session
  // into version 2, even if it points at a Microsoft account.
  if (schema < 2) active = null;

  return {
    version: 2,
    accounts,
    active,
    instances,
    servers,
    settings,
  };
}

function load(): PersistedState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY) ?? localStorage.getItem(LEGACY_STORAGE_KEY);
    if (!raw) return freshState();
    const saved = JSON.parse(raw) as { version?: unknown };
    const parsed = sanitize(saved);
    const schema = Number(saved?.version) || 1;
    // Persist the migration once, so the removed version-1 accounts are gone
    // from storage rather than only hidden in memory.
    if (!localStorage.getItem(STORAGE_KEY) || schema < 2) {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(parsed));
    }
    return parsed;
  } catch {
    return freshState();
  }
}

let state: PersistedState = load();
let remote: MicrosoftAccount[] = [];

function readSession(): string | null {
  try {
    return sessionStorage.getItem(SESSION_KEY);
  } catch {
    return null;
  }
}

function sessionFor(ref: AccountRef | null): string | null {
  return ref ? `${ref.kind}:${ref.id}` : null;
}

function isAuthedFor(ref: AccountRef | null, key = readSession()): boolean {
  return Boolean(key && ref && key === sessionFor(ref));
}

let authed = isAuthedFor(state.active);
let view = { state, remote, authed };

const listeners = new Set<() => void>();

function persist() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Storage can be full or blocked; the session still works in memory.
  }
}

function emit(persistState = true) {
  view = { state, remote, authed };
  if (persistState) persist();
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export interface AppView {
  state: PersistedState;
  remote: MicrosoftAccount[];
  authed: boolean;
}

export function useView(): AppView {
  return useSyncExternalStore(
    subscribe,
    () => view,
    () => view,
  );
}

export function getState(): PersistedState {
  return state;
}

function rememberSession(ref: AccountRef | null) {
  try {
    const key = sessionFor(ref);
    if (key) sessionStorage.setItem(SESSION_KEY, key);
    else sessionStorage.removeItem(SESSION_KEY);
  } catch {
    // Private browsing can block session storage; the in-memory flag still works.
  }
  // The key is for the next reload. This tab is signed in now, even if writing
  // the key was blocked.
  authed = Boolean(ref);
}

// Keep multiple OneClient tabs in sync. Without this, a stale tab can keep the
// old instance list in memory and persist it over another tab's changes.
function adoptStorageState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return;
    state = sanitize(JSON.parse(raw));
    authed = isAuthedFor(state.active);
    emit(false);
  } catch {
    // A malformed write from another tab should not break this one.
  }
}

if (typeof window !== "undefined") {
  window.addEventListener("storage", (event) => {
    if (event.key === STORAGE_KEY || event.key === LEGACY_STORAGE_KEY) adoptStorageState();
  });
}

export function resolveActive(current: AppView = view): Account | null {
  const ref = current.state.active;
  if (!ref) return null;
  if (ref.kind === "microsoft") return current.remote.find((account) => account.id === ref.id) ?? null;
  return current.state.accounts.find((account) => account.id === ref.id) ?? null;
}

function sameRemoteAccounts(a: MicrosoftAccount[], b: MicrosoftAccount[]): boolean {
  return (
    a.length === b.length &&
    a.every(
      (account, index) =>
        account.id === b[index].id &&
        account.name === b[index].name &&
        account.uuid === b[index].uuid &&
        account.expiresAt === b[index].expiresAt &&
        account.owns === b[index].owns,
    )
  );
}

export function setRemoteAccounts(accounts: MicrosoftAccount[], reconcile = true) {
  const unchanged = sameRemoteAccounts(remote, accounts);
  const previousActive = state.active;
  remote = accounts;
  if (reconcile && state.active?.kind === "microsoft" && !remote.some((account) => account.id === state.active?.id)) {
    // Do not fall back to a different account: switching accounts needs a login.
    state = { ...state, active: null };
    rememberSession(null);
  }
  const activeChanged = state.active !== previousActive;
  // Health polling repeats the same account list every 30s. Emitting (and
  // persisting) for it lets an old tab overwrite a newer tab's Fabric choice.
  if (unchanged && !activeChanged) return;
  emit(activeChanged);
}

/** Select an account that has just authenticated (for example Microsoft). */
export function setActive(ref: AccountRef | null) {
  state = { ...state, active: ref };
  rememberSession(ref);
  emit();
}

export async function registerOfflineAccount({
  name,
  email,
  password,
}: {
  name: string;
  email: string;
  password: string;
}): Promise<OfflineAccount> {
  const clean = name.trim();
  if (!/^[A-Za-z0-9_]{3,16}$/.test(clean)) {
    throw new Error("Use 3 to 16 letters, numbers or underscores for the username.");
  }
  const address = email.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address)) {
    throw new Error("Enter a valid email address.");
  }
  if (password.length < 6) throw new Error("Use a password with at least 6 characters.");
  if (password.length > 128) throw new Error("Use a password with 128 characters or fewer.");
  if (
    [...state.accounts, ...remote].some((account) => account.name.toLowerCase() === clean.toLowerCase())
  ) {
    throw new Error("An account with that username already exists.");
  }
  if (state.accounts.some((account) => account.email.toLowerCase() === address)) {
    throw new Error("An account with that email already exists.");
  }

  const { hash, salt } = await hashPassword(password);
  // A double submit or a second tab can pass the checks above while the hash
  // runs. Check the latest state again before this account is appended.
  if (
    [...state.accounts, ...remote].some((account) => account.name.toLowerCase() === clean.toLowerCase())
  ) {
    throw new Error("An account with that username already exists.");
  }
  if (state.accounts.some((account) => account.email.toLowerCase() === address)) {
    throw new Error("An account with that email already exists.");
  }
  const account: OfflineAccount = {
    id: crypto.randomUUID(),
    kind: "offline",
    name: clean,
    uuid: offlineUuid(clean),
    email: address,
    passwordHash: hash,
    passwordSalt: salt,
    createdAt: Date.now(),
  };
  const ref: AccountRef = { kind: "offline", id: account.id };
  state = { ...state, accounts: [...state.accounts, account], active: ref };
  rememberSession(ref);
  emit();
  return account;
}

export async function loginOfflineAccount(name: string, password: string): Promise<OfflineAccount> {
  const clean = name.trim().toLowerCase();
  const account = state.accounts.find((entry) => entry.name.toLowerCase() === clean);
  // Always check a password, even when the name is unknown, so a wrong name and
  // a wrong password take a similar time and give the same message.
  const salt = account?.passwordSalt ?? "";
  const hash = account?.passwordHash ?? "";
  const ok = salt && hash ? await verifyPassword(password, salt, hash) : false;
  if (!account || !ok) throw new Error("That username and password do not match.");
  const ref: AccountRef = { kind: "offline", id: account.id };
  state = { ...state, active: ref };
  rememberSession(ref);
  emit();
  return account;
}

/** End the login but keep the registered account for the next login. */
export function signOut() {
  state = { ...state, active: null };
  rememberSession(null);
  emit();
}

export function removeOfflineAccount(id: string) {
  const activeHere = state.active?.kind === "offline" && state.active.id === id;
  state = {
    ...state,
    accounts: state.accounts.filter((account) => account.id !== id),
    active: activeHere ? null : state.active,
  };
  clearLocalFriends(id);
  if (activeHere) rememberSession(null);
  emit();
}

export function createInstance(data: Omit<Instance, "id" | "createdAt">): Instance {
  const base = data.name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 28);
  let id = `${base || "instance"}-${Math.random().toString(36).slice(2, 6)}`;
  while (state.instances.some((instance) => instance.id === id)) {
    id = `${base || "instance"}-${Math.random().toString(36).slice(2, 8)}`;
  }
  const instance: Instance = { ...data, id, createdAt: Date.now() };
  state = { ...state, instances: [...state.instances, instance] };
  emit();
  return instance;
}

export function updateInstance(id: string, patch: Partial<Instance>) {
  state = {
    ...state,
    instances: state.instances.map((instance) => (instance.id === id ? { ...instance, ...patch } : instance)),
  };
  emit();
}

/** The version tuple the bridge needs to resolve a plan or launch. */
export function planRequest(instance: Instance) {
  return {
    versionId: gameVersionId(instance.versionId),
    loader: instance.loader,
    loaderVersion: instance.loaderVersion,
    platformId: instance.platformId,
  };
}

/**
 * A browser profile that has never seen this bridge starts with no versions
 * even though the game files are on disk. Adopt what the bridge found, once,
 * and only for an empty list so a version the player deleted in this profile
 * is not resurrected.
 */
export function mergeDiscoveredInstances(discovered: Instance[]): number {
  if (state.instances.length || !discovered.length) return 0;
  const instances = discovered.map((instance) => ({ ...instance, versionId: gameVersionId(instance.versionId) }));
  state = { ...state, instances: [...state.instances, ...instances] };
  emit();
  return discovered.length;
}

export function deleteInstance(id: string) {
  state = { ...state, instances: state.instances.filter((instance) => instance.id !== id) };
  emit();
}

export function touchInstance(id: string) {
  updateInstance(id, { lastPlayed: Date.now() });
}

export function updateSettings(patch: Partial<Settings>) {
  state = { ...state, settings: { ...state.settings, ...patch } };
  emit();
}

export function addServer(entry: Omit<ServerEntry, "id" | "createdAt">): ServerEntry {
  const server: ServerEntry = { ...entry, id: crypto.randomUUID(), createdAt: Date.now() };
  state = { ...state, servers: [server, ...state.servers] };
  emit();
  return server;
}

export function updateServer(id: string, patch: Partial<ServerEntry>) {
  state = {
    ...state,
    servers: state.servers.map((server) => (server.id === id ? { ...server, ...patch } : server)),
  };
  emit();
}

export function removeServer(id: string) {
  state = { ...state, servers: state.servers.filter((server) => server.id !== id) };
  emit();
}

export function wipeLocalData() {
  try {
    localStorage.removeItem(LEGACY_STORAGE_KEY);
    sessionStorage.removeItem(SESSION_KEY);
  } catch {
    // Storage can be blocked; resetting in memory is still useful.
  }
  clearAllLocalFriends();
  clearNotifications();
  authed = false;
  state = freshState();
  emit();
}
