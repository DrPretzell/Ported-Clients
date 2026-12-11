/**
 * Metadata for the browser half.
 *
 * The same `src/` engine the bridge uses runs here. A small IndexedDB cache sits
 * under the fetch calls so an instance that has been resolved once can still be
 * planned and previewed with no internet at all.
 */
import { getPlatform } from "../../../src/platform.js";
import { buildPlan } from "../../../src/plan.js";
import {
  applyFabric,
  fabricLoaderVersions as fetchFabricVersions,
  loadFabricProfile,
  loadManifest,
  resolveVersion,
} from "../../../src/version.js";
import { requiredJavaMajor } from "../../../src/javaVersion.js";
import { getState } from "./store";
import { gameVersionId } from "./versionLabel";
import type { Loader, Manifest, PlanSummary, VersionInfo } from "./types";

const DB_NAME = "pretzel.metadata";
const STORE = "responses";
const memory = new Map<string, unknown>();

let dbPromise: Promise<IDBDatabase | null> | null = null;

function openDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === "undefined") return Promise.resolve(null);
  if (!dbPromise) {
    dbPromise = new Promise((resolve) => {
      let request: IDBOpenDBRequest;
      try {
        request = indexedDB.open(DB_NAME, 1);
      } catch {
        resolve(null);
        return;
      }
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE);
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
      request.onblocked = () => resolve(null);
    });
  }
  return dbPromise;
}

export async function cacheGet<T = unknown>(url: string): Promise<T | undefined> {
  if (memory.has(url)) return memory.get(url) as T;
  const db = await openDb();
  if (!db) return undefined;
  return new Promise((resolve) => {
    try {
      const request = db.transaction(STORE, "readonly").objectStore(STORE).get(url);
      request.onsuccess = () => {
        const value = request.result as { data?: T; at?: number } | undefined;
        if (value?.data !== undefined) memory.set(url, value.data);
        resolve(value?.data);
      };
      request.onerror = () => resolve(undefined);
    } catch {
      resolve(undefined);
    }
  });
}

export async function cachePut(url: string, data: unknown): Promise<void> {
  memory.set(url, data);
  const db = await openDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const transaction = db.transaction(STORE, "readwrite");
      transaction.objectStore(STORE).put({ data, at: Date.now() }, url);
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => resolve();
      transaction.onabort = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function cacheStats(): Promise<{ entries: number }> {
  const db = await openDb();
  if (!db) return { entries: memory.size };
  return new Promise((resolve) => {
    try {
      const request = db.transaction(STORE, "readonly").objectStore(STORE).count();
      request.onsuccess = () => resolve({ entries: request.result });
      request.onerror = () => resolve({ entries: memory.size });
    } catch {
      resolve({ entries: memory.size });
    }
  });
}

export async function clearCache(): Promise<void> {
  memory.clear();
  const db = await openDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const transaction = db.transaction(STORE, "readwrite");
      transaction.objectStore(STORE).clear();
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

function jsonResponse(data: unknown): Response {
  return new Response(JSON.stringify(data), { headers: { "content-type": "application/json" } });
}

/**
 * Network-first with a cache fallback; cache-only when the user turned offline
 * mode on. Every metadata URL the engine requests goes through here.
 */
export const metadataFetch = async (input: RequestInfo | URL): Promise<Response> => {
  const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
  const offline = getState().settings.offlineMode;

  if (!offline) {
    try {
      const response = await fetch(url, { cache: "no-store" });
      if (!response.ok) throw new Error(`HTTP ${response.status} for ${url}`);
      const data = await response.json();
      await cachePut(url, data);
      return jsonResponse(data);
    } catch (cause) {
      const cached = await cacheGet(url);
      if (cached !== undefined) return jsonResponse(cached);
      throw cause;
    }
  }

  const cached = await cacheGet(url);
  if (cached !== undefined) return jsonResponse(cached);
  throw new Error(
    "Offline mode is on and this metadata has not been cached yet. Turn offline mode off once to download it.",
  );
};

let manifestCache: Manifest | null = null;

export async function getManifest(): Promise<Manifest> {
  if (manifestCache) return manifestCache;
  try {
    manifestCache = (await loadManifest({ fetchImpl: metadataFetch })) as Manifest;
    return manifestCache;
  } catch (cause) {
    const message = cause instanceof Error ? cause.message : String(cause);
    throw new Error(
      `Could not load Mojang's version manifest. ${message}. ${
        getState().settings.offlineMode ? "You are in offline mode." : "Check the connection and try again."
      }`,
    );
  }
}

interface LocalPlanResult {
  plan: PlanSummary;
  version: { id: string; javaMajor: number; type?: string };
}

const planCache = new Map<string, LocalPlanResult>();
const versionInfoCache = new Map<string, VersionInfo>();

export async function resolvePlan({
  versionId: rawVersionId,
  loader,
  loaderVersion,
  platformId,
}: {
  versionId: string;
  loader: Loader;
  loaderVersion: string;
  platformId: string;
}): Promise<LocalPlanResult> {
  const versionId = gameVersionId(rawVersionId);
  const key = `${versionId}|${loader}|${loaderVersion}|${platformId}`;
  const hit = planCache.get(key);
  if (hit) return hit;

  const manifest = await getManifest();
  const platform = getPlatform(platformId);
  let version = await resolveVersion({ id: versionId, manifest, fetchImpl: metadataFetch, bridgeOrigin: undefined });

  if (loader === "fabric") {
    if (!loaderVersion) throw new Error("Choose a Fabric loader version.");
    const profile = await loadFabricProfile(versionId, loaderVersion, metadataFetch);
    version = applyFabric(version, profile, loaderVersion);
  }

  const plan = (await buildPlan({ version, platform, fetchImpl: metadataFetch })) as Record<string, unknown>;
  const summary: PlanSummary = {
    versionId: String(plan.versionId),
    mainClass: String(plan.mainClass),
    type: plan.type as string | undefined,
    javaMajor: plan.javaMajor as number | null,
    assetIndex: plan.assetIndex as PlanSummary["assetIndex"],
    files: plan.files as PlanSummary["files"],
    totals: plan.totals as PlanSummary["totals"],
    counts: plan.counts as PlanSummary["counts"],
    warnings: plan.warnings as string[],
    platform: { id: platform.id, label: platform.label },
  };

  const result: LocalPlanResult = {
    plan: summary,
    version: {
      id: String(version.id),
      javaMajor: requiredJavaMajor(version),
      type: version.type as string | undefined,
    },
  };
  planCache.set(key, result);
  return result;
}

export async function versionInfo(rawVersionId: string): Promise<VersionInfo> {
  const versionId = gameVersionId(rawVersionId);
  const hit = versionInfoCache.get(versionId);
  if (hit) return hit;
  const manifest = await getManifest();
  const version = await resolveVersion({ id: versionId, manifest, fetchImpl: metadataFetch, bridgeOrigin: undefined });
  const info: VersionInfo = {
    id: String(version.id),
    type: version.type as string | undefined,
    javaMajor: requiredJavaMajor(version),
    releaseTime: (manifest.versions.find((entry) => entry.id === versionId)?.releaseTime ?? undefined) as
      | string
      | undefined,
  };
  versionInfoCache.set(versionId, info);
  return info;
}

export async function loaderVersions(rawVersionId: string): Promise<{ version: string; stable: boolean }[]> {
  const list = (await fetchFabricVersions(gameVersionId(rawVersionId), metadataFetch)) as {
    version: string;
    stable: boolean;
  }[];
  return list.filter((entry) => entry.version);
}

export function resetMetadataCache(): void {
  manifestCache = null;
  planCache.clear();
  versionInfoCache.clear();
}
