/**
 * The last offline identity and look used with this client.
 *
 * A browser profile cannot read another profile's localStorage, so opening the
 * client in a different browser used to arrive as "Player" with a default head
 * even though the same person had just played. The bridge sees the offline
 * name, UUID and Wardrobe selection at launch; this keeps a small, sanitized
 * copy beside the game data for a fresh profile to adopt.
 */
import fs from "node:fs/promises";
import path from "node:path";

export const CLIENT_PROFILE_FILE = "client-profile.json";

const SKIN_CHOICES = ["steve", "alex", "custom"];
const CAPE_ID = /^[A-Za-z0-9_-]{1,40}$/;
const HTTPS_URL = /^https:\/\/[^\s"'<>]{1,500}$/;
const PNG_DATA = /^data:image\/png;base64,[A-Za-z0-9+/=]+$/;
const MAX_SKIN_URL = 256 * 1024;

function profilePath(root) {
  return path.join(root, CLIENT_PROFILE_FILE);
}

function repairUuid(value) {
  const clean = String(value ?? "").replace(/-/g, "").toLowerCase();
  if (!/^[0-9a-f]{32}$/.test(clean)) return "";
  return `${clean.slice(0, 8)}-${clean.slice(8, 12)}-${clean.slice(12, 16)}-${clean.slice(16, 20)}-${clean.slice(20)}`;
}

function cleanName(value) {
  const name = String(value ?? "").trim().slice(0, 16);
  return name && !/[\u0000-\u001f]/.test(name) ? name : "";
}

function cleanSkinUrl(value) {
  const url = String(value ?? "");
  if (url.length > MAX_SKIN_URL) return "";
  return HTTPS_URL.test(url) || PNG_DATA.test(url) ? url : "";
}

function cleanPatch(patch) {
  if (!patch || typeof patch !== "object") return {};
  const out = {};
  const name = cleanName(patch.name);
  if (name) out.name = name;
  const uuid = repairUuid(patch.uuid);
  if (uuid) out.uuid = uuid;
  if (SKIN_CHOICES.includes(patch.skin)) out.skin = patch.skin;
  if (typeof patch.cape === "string" && (patch.cape === "none" || CAPE_ID.test(patch.cape))) out.cape = patch.cape;
  if (patch.skin === "custom") {
    const url = cleanSkinUrl(patch.skinUrl);
    if (url) out.skinUrl = url;
  }
  const at = Number(patch.at);
  if (Number.isFinite(at) && at > 0) out.at = Math.round(at);
  return out;
}

export async function readClientProfile(root) {
  try {
    const parsed = JSON.parse(await fs.readFile(profilePath(root), "utf8"));
    const clean = cleanPatch(parsed);
    // A profile without a name cannot be adopted by the client.
    return clean.name ? { skin: "steve", cape: "none", ...clean } : null;
  } catch {
    return null;
  }
}

/** Merge the fields a launch actually knows; a wardrobe-less launch keeps the look. */
export async function saveClientProfile(root, patch) {
  const current = await readClientProfile(root);
  const next = { skin: "steve", cape: "none", ...(current ?? {}), ...cleanPatch(patch) };
  if (!next.name) return null;
  if (current && JSON.stringify(current) === JSON.stringify(next)) return current;
  await fs.mkdir(root, { recursive: true });
  const temporary = `${profilePath(root)}.part`;
  await fs.writeFile(temporary, JSON.stringify(next, null, 2), { mode: 0o600 });
  await fs.rename(temporary, profilePath(root));
  return next;
}
