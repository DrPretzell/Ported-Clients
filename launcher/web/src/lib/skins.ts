/**
 * Player skins.
 *
 * The Wardrobe offers the two built-in bodies, a Minecraft username resolved
 * through the same public skin service NameMC mirrors, or a 64x64 PNG the
 * player drops in. Whichever it is, the game gets the sheet itself: the bridge
 * downloads or decodes it before launch and writes it into the resource pack.
 */
export type SkinChoice = "steve" | "alex" | "custom";

export interface CustomSkin {
  /** Minecraft name the sheet belongs to, or the uploaded file's name. */
  name: string;
  /** https URL of a 64x64 sheet, or a data: PNG. */
  url: string;
  kind: "name" | "upload";
}

const CUSTOM_KEY = "oneclient.customskin.v1";

export function readCustomSkin(): CustomSkin | null {
  try {
    const raw = localStorage.getItem(CUSTOM_KEY);
    if (!raw) return null;
    const value = JSON.parse(raw) as Partial<CustomSkin>;
    if (typeof value?.url !== "string" || !/^(https:\/\/|data:image\/png;base64,)/.test(value.url)) return null;
    return { name: String(value.name ?? "Custom"), url: value.url, kind: value.kind === "upload" ? "upload" : "name" };
  } catch {
    return null;
  }
}

export function saveCustomSkin(skin: CustomSkin | null) {
  try {
    if (skin) localStorage.setItem(CUSTOM_KEY, JSON.stringify(skin));
    else localStorage.removeItem(CUSTOM_KEY);
  } catch {
    // The preview still changes without storage.
  }
}

/** The sheet a Minecraft name plays with. */
export function skinUrlForName(name: string): string {
  return `https://mc-heads.net/skin/${encodeURIComponent(name.trim())}`;
}

/**
 * Downloads a sheet and keeps it as a data URL. mc-heads allows cross-origin
 * reads, and the file is about a kilobyte, so a searched skin survives going
 * offline for both the 3D preview and the instance the bridge writes.
 */
export async function cacheSheet(url: string): Promise<string> {
  try {
    const response = await fetch(url, { mode: "cors", cache: "no-store" });
    if (!response.ok) return url;
    const blob = await response.blob();
    if (blob.size > 512 * 1024) return url;
    return await new Promise<string>((resolve) => {
      const reader = new FileReader();
      reader.onload = () => {
        const value = typeof reader.result === "string" ? reader.result : "";
        resolve(value.startsWith("data:image/png;base64,") ? value : url);
      };
      reader.onerror = () => resolve(url);
      reader.readAsDataURL(blob);
    });
  } catch {
    return url;
  }
}

/** A face crop for lists, so a friend or search result shows the right head. */
export function headUrlForName(name: string, size = 64): string {
  return `https://mc-heads.net/avatar/${encodeURIComponent(name.trim())}/${size}`;
}

/** Suggestions shown before a search, the same well-known names NameMC lists. */
export const FEATURED_SKINS = ["Dream", "Technoblade", "Notch", "jeb_", "Dinnerbone", "Grumm"];

/** Cosmetic store bundles. Everything is free: OneClient has no checkout. */
export interface StoreBundle {
  id: string;
  name: string;
  blurb: string;
  capes: string[];
  accent: string;
}

export const STORE_BUNDLES: StoreBundle[] = [
  {
    id: "starters",
    name: "Starter Capes",
    blurb: "The three OneClient originals, in every instance from the first launch.",
    capes: ["oneclient", "crimson", "gold"],
    accent: "#4d6cff",
  },
  {
    id: "minecon",
    name: "Minecon Collection",
    blurb: "Every Minecon cape, 2011 through 2016, drawn as OneClient pixel art.",
    capes: ["minecon2011", "minecon2012", "minecon2013", "minecon2015", "minecon2016"],
    accent: "#3fbf82",
  },
  {
    id: "legacy",
    name: "Legacy Vault",
    blurb: "Migrator, Mojang, Scrolls, Translator and the rest of the old catalogue.",
    capes: ["migrator", "mojang", "scrolls", "translator", "common", "founder", "mapmaker"],
    accent: "#e0b86a",
  },
];
