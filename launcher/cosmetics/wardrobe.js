/**
 * Wardrobe, on the game side of the bridge.
 *
 * The tab decides which body and cape the player picked. Two things then make
 * them real inside Java Edition:
 *
 *   1. a resource pack that replaces every default player skin, so a skinless
 *      offline profile shows the chosen body on any version, vanilla included;
 *   2. the bundled Fabric mod, which resolves the same textures for the player
 *      itself, can switch the wide/slim model, and adds the cape — a cape is
 *      part of the profile the game gets from Mojang, and an offline profile
 *      has none, so nothing but a client-side override can draw one.
 *
 * Both only read local files, so they work with no network.
 */
import crypto from "node:crypto";
import fsSync from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";

export const SKIN_CHOICES = ["steve", "alex", "custom"];
const PNG_DATA = "data:image/png;base64,";
/** A 64x64 skin is a few KB; half a megabyte is already generous. */
const SKIN_LIMIT = 512 * 1024;

/**
 * The catalogue is the set of cape textures that ship with the mod, so adding
 * art adds a cape everywhere: the tab reads the same PNGs for its thumbnails.
 */
const CAPE_DIR = path.join(import.meta.dir, "assets", "capes");
export const CAPE_CHOICES = ["none", ...listCapes()].sort((a, b) => (a === "none" ? -1 : b === "none" ? 1 : a.localeCompare(b)));

function listCapes() {
  try {
    return fsSync
      .readdirSync(CAPE_DIR)
      .filter((name) => name.endsWith(".png"))
      .map((name) => name.slice(0, -4));
  } catch {
    return [];
  }
}
export const PACK_NAME = "OneClientWardrobe";
/** How Minecraft names a folder pack in options.txt. */
export const PACK_ID = `file/${PACK_NAME}`;
export const MOD_FILE = "oneclient-cosmetics-1.0.0.jar";

/**
 * Minecraft picks one of its default characters for a skinless profile from the
 * UUID hash, so a pack only guarantees the chosen body if it replaces all of
 * them — both models of all nine.
 */
const DEFAULT_CHARACTERS = ["alex", "ari", "efe", "kai", "makena", "noor", "steve", "sunny", "zuri"];
export const DEFAULT_SKIN_FILES = ["wide", "slim"].flatMap((model) =>
  DEFAULT_CHARACTERS.map((name) => `assets/minecraft/textures/entity/player/${model}/${name}.png`),
);

/**
 * The pack format follows the client jar: 1.20.5 uses resource format 32, 26.x
 * uses its own number and rejects a pack that only declares 32. The launcher
 * reads the real number out of the version's jar and passes it in.
 */
function packMeta(format = 32) {
  // 26.x switched to major/minor pack formats and rejects the old
  // pack_format/supported_formats pair once the client format has a minor part.
  // Those clients want an explicit min_format/max_format instead.
  if (format >= 64) {
    return { pack: { description: "OneClient Wardrobe", min_format: format, max_format: format } };
  }
  return {
    pack: {
      pack_format: format,
      supported_formats: { min_inclusive: 1, max_inclusive: 999 },
      description: "OneClient Wardrobe",
    },
  };
}

const RESOURCE_PACKS = "resourcePacks:";

export function normalizeSelection(input) {
  const skin = SKIN_CHOICES.includes(String(input?.skin)) ? String(input.skin) : "steve";
  const cape = CAPE_CHOICES.includes(String(input?.cape)) ? String(input.cape) : "none";
  // Only a custom body carries a sheet, and only from a place we accept.
  const skinUrl = skin === "custom" && typeof input?.skinUrl === "string" ? input.skinUrl : "";
  return { skin, cape, skinUrl };
}

/**
 * Turns whatever the Wardrobe picked into PNG bytes: the bundled sheet, a
 * data URL from an upload, or a download of a Minecraft name's skin. A bad or
 * non-skin image falls back to Steve rather than writing garbage into the pack.
 */
export async function readSkinSheet({ skin, skinUrl }, assetsDir, cacheDir) {
  if (skin === "custom" && skinUrl) {
    // Cache by URL so a launch with no network still writes the sheet the
    // player picked. Without this a download failure quietly wrote Steve.
    // A data URL is already carried by the selection; caching it would leave a
    // file per upload behind forever.
    const file = cacheDir && !skinUrl.startsWith(PNG_DATA) ? path.join(cacheDir, `sheet-${digest(skinUrl)}.png`) : null;
    const cached = file ? await readBytes(file) : null;
    if (cached && validSheet(cached)) return cached;
    const downloaded = await fetchSheet(skinUrl);
    if (downloaded) {
      if (file) await writeBytes(file, downloaded);
      return downloaded;
    }
    // A torn write from a crash must not become the texture in the pack.
    if (cached && validSheet(cached)) return cached;
  }
  const name = skin === "alex" ? "alex" : "steve";
  return fs.readFile(path.join(assetsDir, "skins", `${name}.png`));
}

function digest(value) {
  return crypto.createHash("sha1").update(value).digest("hex").slice(0, 20);
}

async function readBytes(file) {
  try {
    return await fs.readFile(file);
  } catch {
    return null;
  }
}

async function writeBytes(file, bytes) {
  const temporary = `${file}.part`;
  try {
    await fs.mkdir(path.dirname(file), { recursive: true });
    // Write beside the target and rename, so a kill mid-write never leaves a
    // half sheet where the cache expects a whole one.
    await fs.writeFile(temporary, bytes);
    await fs.rename(temporary, file);
  } catch {
    // A cache that cannot be written is not a failed launch.
  }
}

/** The pack only ever receives a 64-wide PNG of a real skin size. */
function validSheet(bytes) {
  if (!bytes || bytes.length < 64 || bytes.length > SKIN_LIMIT) return false;
  if (bytes[0] !== 0x89 || bytes.toString("latin1", 1, 4) !== "PNG") return false;
  if (bytes.toString("latin1", 12, 16) !== "IHDR") return false;
  const width = bytes.readUInt32BE(16);
  const height = bytes.readUInt32BE(20);
  return width === 64 && (height === 64 || height === 32);
}

async function fetchSheet(url) {
  try {
    let bytes;
    if (url.startsWith(PNG_DATA)) {
      bytes = Buffer.from(url.slice(PNG_DATA.length), "base64");
    } else if (/^https:\/\//i.test(url) || /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?\//i.test(url)) {
      // Only https, plus loopback for a local skin service or a test.
      // A stalled name service must not hold a launch open.
      const response = await fetch(url, { redirect: "follow", signal: AbortSignal.timeout(8000) });
      if (!response.ok) return null;
      bytes = Buffer.from(await response.arrayBuffer());
    } else {
      return null;
    }
    return validSheet(bytes) ? bytes : null;
  } catch {
    return null;
  }
}

/** The mod reads these; an offline launch has no other way to learn the choice. */
export function cosmeticJvmArgs({ player, skin, cape } = {}) {
  const selection = normalizeSelection({ skin, cape });
  if (!player) return [];
  return [
    `-Doneclient.cosmetics.player=${player}`,
    `-Doneclient.cosmetics.skin=${selection.skin}`,
    `-Doneclient.cosmetics.cape=${selection.cape}`,
  ];
}

function readList(raw) {
  try {
    const value = JSON.parse(raw);
    return Array.isArray(value) ? value.filter((entry) => typeof entry === "string") : [];
  } catch {
    return [];
  }
}

/**
 * Adds the pack to `options.txt` without disturbing anything else in the file.
 * The game rewrites options.txt on exit, so this runs before every launch.
 */
export function withResourcePack(optionsText, id = PACK_ID) {
  const text = String(optionsText ?? "");
  const trailing = text.endsWith("\n") ? "\n" : "";
  const lines = text.length > 0 ? text.split(/\r?\n/) : [];
  if (trailing) lines.pop();

  let found = false;
  const out = lines.map((line) => {
    if (!line.startsWith(RESOURCE_PACKS)) return line;
    found = true;
    const list = readList(line.slice(RESOURCE_PACKS.length));
    return `${RESOURCE_PACKS}${JSON.stringify(list.includes(id) ? list : [...list, id])}`;
  });
  if (!found) out.push(`${RESOURCE_PACKS}${JSON.stringify([id])}`);
  return `${out.join("\n")}${trailing}`;
}

/** Removes the pack from the list, leaving every other resource pack alone. */
export function withoutResourcePack(optionsText, id = PACK_ID) {
  const text = String(optionsText ?? "");
  const trailing = text.endsWith("\n") ? "\n" : "";
  const lines = text.length > 0 ? text.split(/\r?\n/) : [];
  if (trailing) lines.pop();

  const out = lines.map((line) => {
    if (!line.startsWith(RESOURCE_PACKS)) return line;
    const list = readList(line.slice(RESOURCE_PACKS.length));
    return `${RESOURCE_PACKS}${JSON.stringify(list.filter((entry) => entry !== id))}`;
  });
  return `${out.join("\n")}${trailing}`;
}

/** Writes the pack: the chosen sheet under every default-skin path. */
export async function installResourcePack({ gameDir, sheet, custom = false, packFormat = 32 }) {
  const root = path.join(gameDir, "resourcepacks", PACK_NAME);

  await fs.mkdir(root, { recursive: true });
  await fs.writeFile(path.join(root, "pack.mcmeta"), `${JSON.stringify(packMeta(packFormat), null, 2)}\n`);
  for (const relative of DEFAULT_SKIN_FILES) {
    const target = path.join(root, relative);
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, sheet);
  }
  if (custom) {
    // The mod asks for oneclient:textures/skins/custom.png when the Wardrobe
    // wears an uploaded or searched skin; a resource pack can provide it.
    const target = path.join(root, "assets", "oneclient", "textures", "skins", "custom.png");
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, sheet);
  }
  return root;
}

export async function enableResourcePack({ gameDir }) {
  const file = path.join(gameDir, "options.txt");
  let options = "";
  try {
    options = await fs.readFile(file, "utf8");
  } catch {
    // The game has not written options.txt yet; make one it can parse.
  }
  const next = withResourcePack(options);
  if (next === options) return false;
  await fs.writeFile(file, next);
  return true;
}

/** Only Fabric loads mods, so vanilla instances get the pack alone. */
export async function installMod({ gameDir, modJar }) {
  try {
    await fs.access(modJar);
  } catch {
    return null;
  }
  const dir = path.join(gameDir, "mods");
  await fs.mkdir(dir, { recursive: true });
  const target = path.join(dir, MOD_FILE);
  await fs.copyFile(modJar, target);
  return target;
}

/**
 * Undoes a previous wardrobe. Without it, an instance launched with a Microsoft
 * account would keep showing the last offline skin the tab picked.
 */
export async function clearWardrobe({ gameDir }) {
  const file = path.join(gameDir, "options.txt");
  try {
    const options = await fs.readFile(file, "utf8");
    const next = withoutResourcePack(options);
    if (next !== options) await fs.writeFile(file, next);
  } catch {
    // No options.txt means the pack was never enabled.
  }
  await fs.rm(path.join(gameDir, "resourcepacks", PACK_NAME), { recursive: true, force: true }).catch(() => {});
  await fs.rm(path.join(gameDir, "mods", MOD_FILE), { force: true }).catch(() => {});
}

export async function applyWardrobe({ gameDir, loader, selection, assetsDir, modJar, cacheDir, packFormat = 32 }) {
  const chosen = normalizeSelection(selection);
  const sheet = await readSkinSheet(chosen, assetsDir, cacheDir);
  await installResourcePack({ gameDir, sheet, custom: chosen.skin === "custom", packFormat });
  await enableResourcePack({ gameDir });
  const mod = loader === "fabric" ? await installMod({ gameDir, modJar }) : null;
  return { ...chosen, sheet: Boolean(sheet), mod };
}
