/**
 * Port of `packages/oneclient_mc/src/install.rs::plan_downloads`.
 *
 * Builds the complete, deduplicated download plan for one resolved version:
 * client jar, rule-filtered libraries, native classifiers, the log config and
 * every asset object. The browser uses it to show sizes and a file list; the
 * bridge uses the same plan to fetch bytes.
 */
import { ruleEnv } from "./platform.js";
import { rulesAllow } from "./rules.js";
import { artifactRelPath, libraryPath } from "./maven.js";
import { fetchJson } from "./version.js";
import { requiredJavaMajor } from "./javaVersion.js";

export const ASSET_CDN = "https://resources.download.minecraft.net";

/** Fabric loader profiles list a Maven base URL instead of per-file downloads. */
function mavenUrl(base, relativePath) {
  return `${String(base).replace(/\/+$/, "")}/${relativePath}`;
}

export function isLegacyAssets(assetsId) {
  return assetsId === "legacy" || assetsId === "pre-1.6";
}

function assetEntry(name, object) {
  const hash = String(object.hash ?? "");
  const sub = hash.slice(0, 2);
  return {
    kind: "asset",
    name,
    relPath: `assets/objects/${sub}/${hash}`,
    url: `${ASSET_CDN}/${sub}/${hash}`,
    size: Number(object.size ?? 0),
    sha1: hash,
  };
}

export async function buildPlan({ version, platform, fetchImpl }) {
  const env = ruleEnv(platform, {});
  const libraries = [];
  const natives = [];
  const warnings = [];
  let excludedLibraries = 0;

  for (const library of version.libraries ?? []) {
    if (library.rules && !rulesAllow(library.rules, env)) {
      excludedLibraries += 1;
      continue;
    }
    if (library.downloadable === false) continue;

    // Mojang manifests carry explicit per-file downloads; loader profiles such
    // as Fabric's carry a Maven base URL plus the coordinate's own checksum.
    const artifact = library.downloads?.artifact;
    const artifactPath = artifact?.path ?? (library.url ? libraryPath(library.name) : null);
    const artifactUrl = artifact?.url ?? (library.url ? mavenUrl(library.url, artifactPath ?? "") : null);

    if (artifactPath && artifactUrl) {
      libraries.push({
        kind: "library",
        name: library.name,
        relPath: `libraries/${artifactPath}`,
        url: artifactUrl,
        size: Number(artifact?.size ?? library.size ?? 0),
        sha1: artifact?.sha1 ?? library.sha1 ?? null,
      });
    }

    const classifier = library.natives?.[platform.os];
    if (classifier) {
      const download = library.downloads?.classifiers?.[classifier];
      if (download?.url) {
        natives.push({
          kind: "native",
          name: `${library.name}:${classifier}`,
          relPath: `libraries/${download.path ?? libraryPath(`${library.name}:${classifier}`)}`,
          url: download.url,
          size: Number(download.size ?? 0),
          sha1: download.sha1 ?? null,
          extract: true,
        });
      }
    }
  }

  const clientDownload = version.downloads?.client;
  const client = [];
  if (clientDownload?.url) {
    client.push({
      kind: "client",
      name: `client ${version.id}`,
      relPath: `versions/${version.id}/${version.id}.jar`,
      url: clientDownload.url,
      size: Number(clientDownload.size ?? 0),
      sha1: clientDownload.sha1 ?? null,
    });
  } else {
    warnings.push("This version has no client jar download (a loader-only manifest).");
  }

  const logging = [];
  const logFile = version.logging?.client?.file;
  if (logFile?.url) {
    logging.push({
      kind: "logging",
      name: logFile.id ?? "log config",
      relPath: `assets/log_configs/${logFile.id ?? "client.xml"}`,
      url: logFile.url,
      size: Number(logFile.size ?? 0),
      sha1: logFile.sha1 ?? null,
    });
  }

  const assets = [];
  let assetIndex = null;
  const assetsId = version.assets ?? version.assetIndex?.id ?? "";

  if (isLegacyAssets(assetsId)) {
    warnings.push(
      `This version uses the pre-1.6 "${assetsId}" asset layout, which is not ported: the file list below covers the jar, libraries and natives only.`,
    );
  } else if (version.assetIndex?.url) {
    const index = await fetchJson(version.assetIndex.url, fetchImpl);
    const objects = index.objects ?? {};
    for (const [name, object] of Object.entries(objects)) {
      assets.push(assetEntry(name, object));
    }
    assetIndex = {
      id: index.id ?? assetsId,
      url: version.assetIndex.url,
      count: assets.length,
      bytes: assets.reduce((sum, item) => sum + item.size, 0),
      // Kept for the bridge, which writes assets/indexes/<id>.json; trimmed
      // from the wire summary so the browser does not carry 400 KB around.
      raw: index,
    };
  } else {
    warnings.push("This version declares no asset index; only the jar, libraries and natives will be installed.");
  }

  const total = (items) => items.reduce((sum, item) => sum + item.size, 0);
  const totals = {
    assets: total(assets),
    libraries: total(libraries),
    natives: total(natives),
    client: total(client),
    logging: total(logging),
    all: total(assets) + total(libraries) + total(natives) + total(client) + total(logging),
  };

  const files = [...client, ...libraries, ...natives, ...logging];

  return {
    versionId: version.id,
    mainClass: version.mainClass,
    type: version.type,
    javaMajor: requiredJavaMajor(version),
    assetIndex,
    files,
    assets,
    libraries,
    natives,
    logging,
    client,
    totals,
    counts: {
      files: files.length,
      assets: assets.length,
      libraries: libraries.length,
      natives: natives.length,
      excludedLibraries,
    },
    warnings,
  };
}

/** Every file the plan needs, in install order. */
export function planFileList(plan) {
  return [...plan.client, ...plan.libraries, ...plan.natives, ...plan.logging, ...plan.assets];
}
