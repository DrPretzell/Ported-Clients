/**
 * Installed versions on disk.
 *
 * The web client keeps its instance list in localStorage, which is per browser
 * profile. Opening the client in a different browser therefore used to show an
 * empty Home even though the game files were there. Every install/launch now
 * writes a small `oneclient-instance.json` beside the game files and the bridge
 * can list what exists, so any browser profile can adopt the versions already
 * installed on this computer.
 */
import fs from "node:fs/promises";
import path from "node:path";

export const INSTANCE_META_FILE = "oneclient-instance.json";

const VERSION_ID = /^[A-Za-z0-9._-]{1,64}$/;
const LOADER_VERSION = /^[A-Za-z0-9._+-]{0,64}$/;
const LOADERS = new Set(["vanilla", "fabric"]);
// The launcher makes ids like minecraft-26-1-2-2h0i; anything else is not one
// of its instances and is left alone.
const INSTANCE_ID = /^[A-Za-z0-9_-]{1,64}$/;

function metaPath(dir) {
  return path.join(dir, INSTANCE_META_FILE);
}

export async function readInstanceMeta(dir) {
  try {
    const parsed = JSON.parse(await fs.readFile(metaPath(dir), "utf8"));
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

/** Only the fields the client understands, with values the UI can render. */
function cleanPatch(patch) {
  const out = {};
  if (!patch || typeof patch !== "object") return out;
  if (typeof patch.name === "string" && patch.name.trim()) out.name = patch.name.trim().slice(0, 60);
  if (typeof patch.versionId === "string" && VERSION_ID.test(patch.versionId)) out.versionId = patch.versionId;
  if (LOADERS.has(patch.loader)) out.loader = patch.loader;
  if (typeof patch.loaderVersion === "string" && LOADER_VERSION.test(patch.loaderVersion)) {
    out.loaderVersion = patch.loaderVersion;
  }
  if (typeof patch.platformId === "string" && /^[a-z0-9-]{1,32}$/.test(patch.platformId)) out.platformId = patch.platformId;
  for (const key of ["memoryMb", "createdAt", "lastPlayed", "width", "height"]) {
    const value = Number(patch[key]);
    if (Number.isFinite(value) && value > 0) out[key] = Math.round(value);
  }
  if (typeof patch.fullscreen === "boolean") out.fullscreen = patch.fullscreen;
  for (const key of ["jvmArgs", "gameArgs", "javaPath"]) {
    if (typeof patch[key] === "string") out[key] = patch[key].slice(0, key === "javaPath" ? 400 : 2000);
  }
  return out;
}

/**
 * Merge fields into an instance's metadata. Repeated launches usually change
 * nothing, so an unchanged record is not rewritten.
 */
export async function saveInstanceMeta(dir, patch) {
  const current = await readInstanceMeta(dir);
  const next = { ...(current ?? {}), ...cleanPatch(patch), id: path.basename(dir) };
  if (current && JSON.stringify(current) === JSON.stringify(next)) return current;
  await fs.mkdir(dir, { recursive: true });
  const temporary = `${metaPath(dir)}.part`;
  await fs.writeFile(temporary, JSON.stringify(next, null, 2));
  await fs.rename(temporary, metaPath(dir));
  return next;
}

const FABRIC_LOG = /Loading Minecraft (\S+) with Fabric Loader (\S+)/;
const VANILLA_LOG = /Loading Minecraft (\S+)/;

/** Older instances predate the metadata file but their game log names the version. */
export async function inferFromLog(dir) {
  try {
    const text = await fs.readFile(path.join(dir, "logs", "latest.log"), "utf8");
    const fabric = FABRIC_LOG.exec(text);
    if (fabric && VERSION_ID.test(fabric[1])) {
      return {
        versionId: fabric[1],
        loader: "fabric",
        loaderVersion: LOADER_VERSION.test(fabric[2]) ? fabric[2] : "",
      };
    }
    const vanilla = VANILLA_LOG.exec(text);
    if (vanilla && VERSION_ID.test(vanilla[1])) return { versionId: vanilla[1], loader: "vanilla", loaderVersion: "" };
  } catch {
    // No log yet (installed but never launched).
  }
  return null;
}

/** The id of the computer this bridge runs on, as the plan engine names it. */
export function hostPlatformId(platform = process.platform, arch = process.arch) {
  if (platform === "win32") {
    return arch === "arm64" ? "windows-arm64" : arch === "ia32" ? "windows-x86" : "windows-x64";
  }
  if (platform === "darwin") return arch === "arm64" ? "osx-arm64" : "osx-x64";
  if (arch === "arm64") return "linux-arm64";
  if (arch === "arm") return "linux-arm32";
  if (arch === "ia32") return "linux-x86";
  return "linux-x64";
}

function numberOr(value, fallback) {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? number : fallback;
}

/** Every game folder that can be opened as an instance, newest played first. */
export async function discoverInstances(instancesDir, platformId = hostPlatformId()) {
  let entries;
  try {
    entries = await fs.readdir(instancesDir, { withFileTypes: true });
  } catch {
    return [];
  }

  const found = [];
  for (const entry of entries) {
    if (!entry.isDirectory() || !INSTANCE_ID.test(entry.name)) continue;
    const dir = path.join(instancesDir, entry.name);
    const meta = await readInstanceMeta(dir);
    const inferred =
      typeof meta?.versionId === "string" && VERSION_ID.test(meta.versionId) ? null : await inferFromLog(dir);
    const versionId = inferred?.versionId ?? meta?.versionId;
    if (typeof versionId !== "string" || !VERSION_ID.test(versionId)) continue;

    const stat = await fs.stat(dir).catch(() => null);
    const log = await fs.stat(path.join(dir, "logs", "latest.log")).catch(() => null);
    const loader = inferred?.loader ?? (meta?.loader === "fabric" ? "fabric" : "vanilla");
    found.push({
      id: entry.name,
      name: typeof meta?.name === "string" && meta.name.trim() ? meta.name.trim() : `Minecraft ${versionId}`,
      versionId,
      loader,
      loaderVersion: inferred ? inferred.loaderVersion : typeof meta?.loaderVersion === "string" ? meta.loaderVersion : "",
      platformId: typeof meta?.platformId === "string" ? meta.platformId : platformId,
      memoryMb: numberOr(meta?.memoryMb, 4096),
      createdAt: numberOr(meta?.createdAt, stat?.birthtimeMs || stat?.mtimeMs || Date.now()),
      // A launch is what writes lastPlayed. Trust a metadata file even when it
      // has no timestamp: its log mtime may have been touched by something else
      // and would reorder the Home page. Only legacy folders fall back to the log.
      lastPlayed: meta ? Number(meta.lastPlayed) || undefined : log?.mtimeMs || undefined,
      width: numberOr(meta?.width, 854),
      height: numberOr(meta?.height, 480),
      fullscreen: Boolean(meta?.fullscreen),
      jvmArgs: typeof meta?.jvmArgs === "string" ? meta.jvmArgs : "",
      gameArgs: typeof meta?.gameArgs === "string" ? meta.gameArgs : "",
      javaPath: typeof meta?.javaPath === "string" ? meta.javaPath : "",
    });
  }

  return found.sort((a, b) => (b.lastPlayed ?? b.createdAt) - (a.lastPlayed ?? a.createdAt));
}
