import { useEffect, useState } from "react";

/**
 * OneClient's version-art manifest, served by the bridge from
 * `data-v2.polyfrost.org/oneclient/versions/arts.json`.
 *
 * The manifest is a flat version -> key-art path map. The Rust launcher resolves
 * an exact patch first, then the major.minor line (26.1.2 -> 26.1), then a bare
 * major line, and finally the manifest's `default` (the dirt background).
 * Pre-release suffixes resolve to their numeric patch (1.21.6-pre1 -> 1.21.6)
 * before falling back to the minor line, so a pre-release does not lose its
 * version-art. Keeping the same order here means the browser shows the same
 * banner the desktop launcher does.
 */
export type VersionArts = Record<string, string>;

let cached: VersionArts | null = null;
let pending: Promise<VersionArts> | null = null;

async function fetchVersionArts(): Promise<VersionArts> {
  if (cached) return cached;
  if (!pending) {
    pending = fetch("/api/version-arts", { cache: "no-store" })
      .then(async (response) => {
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const data = (await response.json()) as { arts?: VersionArts };
        return data.arts ?? {};
      })
      .then((arts) => {
        // Do not memoize an empty result: the bridge may still be starting,
        // and a later render should be allowed to retry.
        if (Object.keys(arts).length) cached = arts;
        return arts;
      })
      .catch(() => ({}))
      .finally(() => {
        pending = null;
      });
  }
  return pending;
}

export function loadVersionArts(): Promise<VersionArts> {
  return fetchVersionArts();
}

export function resolveVersionArt(arts: VersionArts, versionId: string): string | null {
  const exact = arts[versionId];
  if (exact) return exact;

  const match = /^(\d+)(?:\.(\d+))?(?:\.(\d+))?/.exec(versionId);
  if (!match) return arts.default ?? null;

  const [, major, minor, patch] = match;
  if (minor && patch) {
    const patchKey = `${major}.${minor}.${patch}`;
    if (arts[patchKey]) return arts[patchKey];
  }
  if (minor) {
    const minorKey = `${major}.${minor}`;
    if (arts[minorKey]) return arts[minorKey];
  }

  return arts[major] ?? arts.default ?? null;
}

/**
 * The URL for one version's key art, or null while loading/without a manifest.
 * `retryKey` is the bridge status: when the bridge comes online after the first
 * request failed, banners get another chance instead of staying on the fallback
 * for the whole session.
 */
export function useVersionArt(versionId: string, retryKey = ""): string | null {
  const [url, setUrl] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    setUrl(null);
    loadVersionArts().then((arts) => {
      if (alive) setUrl(resolveVersionArt(arts, versionId));
    });
    return () => {
      alive = false;
    };
  }, [versionId, retryKey]);

  return url;
}
