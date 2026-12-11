/**
 * Network-first, cache-fallback JSON fetch for the bridge.
 *
 * This is what keeps Java Edition launchable after a first run even when the
 * machine is offline: manifests, version JSONs, Fabric profiles and asset
 * indexes are all cached under the data folder. Install still needs the network
 * for missing bytes, but launching an already installed instance does not.
 */
import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";

function jsonResponse(data) {
  return new Response(JSON.stringify(data), { headers: { "content-type": "application/json" } });
}

export function createCachedFetch({ dir, ttlMs = 30 * 60_000, log } = {}) {
  return async function cachedFetch(url) {
    const key = createHash("sha1").update(String(url)).digest("hex");
    const file = path.join(dir, `${key}.json`);

    let cached = null;
    try {
      cached = JSON.parse(await fs.readFile(file, "utf8"));
    } catch {
      cached = null;
    }

    if (cached?.data && ttlMs > 0 && Date.now() - cached.at < ttlMs) {
      return jsonResponse(cached.data);
    }

    try {
      const response = await fetch(url);
      if (!response.ok) throw new Error(`HTTP ${response.status} for ${url}`);
      const data = await response.json();
      await fs.mkdir(dir, { recursive: true });
      await fs.writeFile(file, JSON.stringify({ url, at: Date.now(), data }));
      return jsonResponse(data);
    } catch (error) {
      if (cached?.data) {
        log?.(`Mojang/Fabric metadata unreachable, using the local copy of ${url}`);
        return jsonResponse(cached.data);
      }
      throw error;
    }
  };
}
