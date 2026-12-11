/**
 * The Wardrobe catalogue.
 *
 * Ids match `cosmetics/assets/capes/<id>.png` exactly: the bridge lists that
 * folder and hands the same ids to the in-game mod, so a cape cannot exist in
 * one place and be missing in the other.
 */
import { readCustomSkin } from "./skins";

export type SkinChoice = "steve" | "alex" | "custom";


export interface CapeEntry {
  id: string;
  label: string;
}

export const SKINS: Array<{ id: SkinChoice; label: string }> = [
  { id: "steve", label: "Steve" },
  { id: "alex", label: "Alex" },
  { id: "custom", label: "Custom" },
];

/** Ordered by what a player reaches for first, not alphabetically. */
export const CAPES: CapeEntry[] = [
  { id: "none", label: "No cape" },
  { id: "oneclient", label: "OneClient" },
  { id: "crimson", label: "Crimson" },
  { id: "gold", label: "Gold" },
  { id: "migrator", label: "Migrator" },
  { id: "cherry", label: "Cherry" },
  { id: "anniversary", label: "Anniversary" },
  { id: "mojang", label: "Mojang" },
  { id: "mapmaker", label: "Mapmaker" },
  { id: "common", label: "Common" },
  { id: "founder", label: "Founder" },
  { id: "purple", label: "Purple Heart" },
  { id: "turtle", label: "Turtle" },
  { id: "realms", label: "Realms" },
  { id: "cobalt", label: "Cobalt" },
  { id: "minecon2011", label: "Minecon 2011" },
  { id: "minecon2012", label: "Minecon 2012" },
  { id: "minecon2013", label: "Minecon 2013" },
  { id: "minecon2015", label: "Minecon 2015" },
  { id: "minecon2016", label: "Minecon 2016" },
  { id: "scrolls", label: "Scrolls" },
  { id: "translator", label: "Translator" },
  { id: "snowman", label: "Snowman" },
  { id: "spade", label: "Spade" },
  { id: "birthday", label: "Birthday" },
  { id: "follower", label: "Follower" },
  { id: "menace", label: "Menace" },
];

const CAPE_IDS = new Set(CAPES.map((cape) => cape.id));
const SKIN_KEY = "oneclient.skin.v1";
const CAPE_KEY = "oneclient.cape.v2";

export interface WardrobeSelection {
  skin: SkinChoice;
  cape: string;
}

/** The two built-in sheets that ship with the client. */
export function skinSheet(skin: SkinChoice): string {
  return `/brand/skins/${skin === "alex" ? "alex" : "steve"}.png`;
}

export function capeTexture(cape: string): string {
  return `/brand/capes/${cape}.png`;
}

export function readWardrobe(): WardrobeSelection {
  try {
    const stored = localStorage.getItem(SKIN_KEY);
    const skin: SkinChoice = stored === "alex" ? "alex" : stored === "custom" ? "custom" : "steve";
    const raw = localStorage.getItem(CAPE_KEY) ?? localStorage.getItem("oneclient.cape.v1") ?? "none";
    const cape = raw === "red" ? "crimson" : CAPE_IDS.has(raw) ? raw : "none";
    return { skin, cape };
  } catch {
    return { skin: "steve", cape: "none" };
  }
}

export function saveWardrobe(next: Partial<WardrobeSelection>) {
  try {
    if (next.skin) localStorage.setItem(SKIN_KEY, next.skin);
    if (next.cape) localStorage.setItem(CAPE_KEY, next.cape);
  } catch {
    // The preview still changes without storage.
  }
}

/** The sheet the head avatar and the 3D preview draw for this account. */
export function sheetForAccount(account: { kind?: string; uuid?: string } | null | undefined): string {
  const selection = readWardrobe();
  if (selection.skin === "custom") {
    const custom = readCustomSkin();
    if (custom) return custom.url;
  }
  if (account?.kind === "microsoft" && account.uuid) {
    return `https://mc-heads.net/skin/${encodeURIComponent(account.uuid)}`;
  }
  return skinSheet(selection.skin === "alex" ? "alex" : "steve");
}

export interface LaunchSelection extends WardrobeSelection {
  /** Only for a custom body: the sheet the bridge should write into the pack. */
  skinUrl?: string;
  skinName?: string;
}

/**
 * What the launch should send. A Microsoft account keeps its own Mojang skin
 * until the player actually picks something here; an offline account always
 * needs the override, because its profile carries no skin at all.
 */
export function cosmeticsFor(account: { kind?: string } | null | undefined): LaunchSelection | undefined {
  const selection = readWardrobe();
  const custom = selection.skin === "custom" ? readCustomSkin() : null;
  if (account?.kind === "microsoft" && selection.skin === "steve" && selection.cape === "none") return undefined;
  if (selection.skin === "custom" && !custom) return { skin: "steve", cape: selection.cape };
  return {
    ...selection,
    ...(custom ? { skinUrl: custom.url, skinName: custom.name } : {}),
  };
}
