/**
 * The Java major a Minecraft version needs.
 *
 * Mojang's modern version JSON declares `javaVersion.majorVersion`; older
 * versions and some loader profiles do not. Falling back to the newest Java on
 * the machine would run 1.8.9 on Java 21, so absent metadata is inferred from
 * the version id instead. This mirrors the runtime choice OneClient uses for a
 * cluster: Java 8 for legacy, 17 for 1.17-1.20.4, 21 for 1.20.5+, 25 for 26.x.
 */
export function requiredJavaMajor(version, versionId) {
  const declared = Number(version?.javaVersion?.majorVersion);
  // 1.17 is the one generation that declares Java 16, which Adoptium no
  // longer ships. Java 17 is the supported successor and runs 1.17 fine.
  if (declared === 16) return 17;
  if (Number.isFinite(declared) && declared > 0) return declared;

  const id = String(versionId ?? version?.id ?? "")
    .replace(/-(?:fabric|forge|neoforge|quilt|ornithe).*$/i, "")
    .trim();

  const standard = /^1\.(\d+)(?:\.(\d+))?/.exec(id);
  if (standard) {
    const minor = Number(standard[1]);
    const patch = Number(standard[2] ?? 0);
    if (minor <= 16) return 8;
    if (minor <= 19) return 17;
    if (minor === 20) return patch >= 5 ? 21 : 17;
    return 21;
  }

  // Minecraft's 2026 version scheme (26.1.2, 26.3) targets Java 25.
  const modern = /^(\d{2,})\./.exec(id);
  if (modern && Number(modern[1]) >= 26) return 25;

  return 21;
}
