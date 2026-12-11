/**
 * Port of the metadata half of `packages/oneclient_mc/src/manifest.rs`, plus the
 * Fabric loader merge OneClient performs when it prepares a modded instance.
 *
 * Everything here talks to Mojang's public, CORS-enabled endpoints directly, so
 * it runs unchanged in a browser tab.
 */
import { mergeVersion } from "./merge.js";

export { mergeVersion };

export const VERSION_MANIFEST_URL = "https://launchermeta.mojang.com/mc/game/version_manifest_v2.json";
export const FABRIC_META_URL = "https://meta.fabricmc.net";

export async function fetchJson(url, fetchImpl = globalThis.fetch) {
  const response = await fetchImpl(url);
  if (!response.ok) throw new Error(`HTTP ${response.status} for ${url}`);
  return response.json();
}

export async function loadManifest({ fetchImpl, bridgeOrigin } = {}) {
  if (!bridgeOrigin) {
    try {
      return await fetchJson(VERSION_MANIFEST_URL, fetchImpl);
    } catch (error) {
      // Fall through to the bridge when the public endpoint is unreachable
      // (offline machines still get the bridge's cached copy).
    }
  }
  if (!bridgeOrigin) throw new Error("Could not load the version manifest");
  return fetchJson(`${bridgeOrigin}/api/manifest`, fetchImpl);
}

export function findVersion(manifest, id) {
  return (manifest?.versions ?? []).find((entry) => entry.id === id) ?? null;
}

/**
 * Load one version JSON, following `inheritedFrom` (Mojang) or `inheritsFrom`
 * (Fabric profile JSON) and merging the parent underneath the child.
 */
export async function resolveVersion({ id, manifest, fetchImpl, bridgeOrigin, seen = new Set() }) {
  if (seen.has(id)) throw new Error(`cyclic version inheritance at ${id}`);
  seen.add(id);

  const entry = findVersion(manifest, id);
  let raw;
  if (bridgeOrigin) {
    raw = await fetchJson(`${bridgeOrigin}/api/version?id=${encodeURIComponent(id)}`, fetchImpl);
  } else {
    if (!entry) throw new Error(`version ${id} is not in the manifest`);
    raw = await fetchJson(entry.url, fetchImpl);
  }

  const parentId = raw.inheritedFrom ?? raw.inheritsFrom ?? null;
  if (parentId && parentId !== id) {
    const parent = await resolveVersion({ id: parentId, manifest, fetchImpl, bridgeOrigin, seen });
    raw = mergeVersion(raw, parent);
  }
  return raw;
}

export async function fabricLoaderVersions(mcVersion, fetchImpl = globalThis.fetch) {
  const url = `${FABRIC_META_URL}/v2/versions/loader/${encodeURIComponent(mcVersion)}`;
  try {
    const list = await fetchJson(url, fetchImpl);
    return (Array.isArray(list) ? list : []).map((entry) => ({
      version: entry.loader?.version ?? entry.version,
      stable: entry.loader?.stable ?? entry.stable ?? true,
    }));
  } catch {
    return [];
  }
}

export async function loadFabricProfile(mcVersion, loaderVersion, fetchImpl = globalThis.fetch) {
  const url = `${FABRIC_META_URL}/v2/versions/loader/${encodeURIComponent(mcVersion)}/${encodeURIComponent(loaderVersion)}/profile/json`;
  return fetchJson(url, fetchImpl);
}

/**
 * Merge a Fabric loader profile onto the vanilla version, the same way the Rust
 * launcher merges a loader manifest: parent libraries first, loader libraries
 * after, loader main class wins.
 */
export function applyFabric(vanilla, profile, loaderVersion) {
  const merged = {
    ...structuredClone(vanilla),
    id: `${vanilla.id}-fabric${loaderVersion}`,
    mainClass: profile.mainClass ?? vanilla.mainClass,
    libraries: [...(vanilla.libraries ?? []), ...(profile.libraries ?? [])],
    arguments: {
      game: [...(profile.arguments?.game ?? []), ...(vanilla.arguments?.game ?? [])],
      jvm: [...(profile.arguments?.jvm ?? []), ...(vanilla.arguments?.jvm ?? [])],
    },
  };
  merged.minecraftArguments = vanilla.minecraftArguments ?? profile.minecraftArguments;
  merged.fabric = { loader: loaderVersion, vanilla: vanilla.id };
  return merged;
}
