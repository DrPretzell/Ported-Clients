/**
 * The label OneClient shows for an instance on Home.
 *
 * Older instances were named `Minecraft <version> Fabric`; the loader is drawn
 * separately beside the title. Strip both the generated prefix and the trailing
 * loader so the hero cannot say "Fabric" twice.
 */
export function cleanVersionLabel(value: string): string {
  return value
    .replace(/^Minecraft\s+/i, "")
    .replace(/-fabric[^-]*$/i, "")
    .replace(/\s+fabric(?:\s+\d[\w.-]*)?$/i, "")
    .trim();
}

/**
 * The Mojang version inside an instance id. Instances inferred from a game log
 * can carry the loader build (`1.21.6-fabric0.20.1`); the bridge and the version
 * manifest want `1.21.6`. A pre-release suffix is not a loader and stays.
 */
export function gameVersionId(value: string): string {
  return String(value ?? "")
    .replace(/-(?:fabric|quilt|forge|neoforge)[\d.]*$/i, "")
    .trim();
}

export function versionLabel(name: string, versionId: string): string {
  return cleanVersionLabel(name) || cleanVersionLabel(versionId) || versionId;
}
