/**
 * Instances inferred from a game log can carry the loader build in their version
 * id (1.21.6-fabric0.20.1). Modrinth's version filter wants the game version
 * alone; a pre-release such as 1.21.6-pre1 is not a loader suffix and stays.
 */
export function minecraftGameVersion(value) {
  return String(value ?? "").replace(/-(?:fabric|quilt|forge|neoforge)[\d.]*$/i, "");
}
