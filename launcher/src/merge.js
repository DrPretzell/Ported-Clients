/**
 * Version inheritance merge (Mojang `inheritedFrom`, Fabric `inheritsFrom`).
 *
 * The child wins for scalars, libraries are appended parent-then-child, and the
 * `arguments` blocks are concatenated in the same order. This mirrors what the
 * Rust launcher does when it stitches a loader manifest onto a vanilla one.
 */
export function mergeVersion(child, parent) {
  const out = structuredClone(parent);

  const scalarKeys = [
    "id",
    "type",
    "mainClass",
    "assets",
    "assetIndex",
    "javaVersion",
    "logging",
    "releaseTime",
    "time",
    "complianceLevel",
    "minimumLauncherVersion",
  ];
  for (const key of scalarKeys) {
    if (child[key] !== undefined) out[key] = child[key];
  }

  out.libraries = [...(parent.libraries ?? []), ...(child.libraries ?? [])];

  if (parent.arguments || child.arguments) {
    out.arguments = {
      game: [...(parent.arguments?.game ?? []), ...(child.arguments?.game ?? [])],
      jvm: [...(parent.arguments?.jvm ?? []), ...(child.arguments?.jvm ?? [])],
    };
  }

  if (child.minecraftArguments) out.minecraftArguments = child.minecraftArguments;
  out.downloads = { ...(parent.downloads ?? {}), ...(child.downloads ?? {}) };

  // Never let the parent's inheritance marker survive onto the merged result.
  delete out.inheritedFrom;
  delete out.inheritsFrom;

  return out;
}
