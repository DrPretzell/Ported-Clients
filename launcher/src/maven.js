/**
 * Maven coordinate helpers, matching `interfrost::utils::get_path_from_artifact`
 * used by the Rust launcher.
 *
 * Coordinates are `group:artifact:version[:classifier][@ext]`.
 */

export function splitCoordinate(name) {
  const raw = String(name ?? "");
  const at = raw.lastIndexOf("@");
  const ext = at === -1 ? "jar" : raw.slice(at + 1) || "jar";
  const body = at === -1 ? raw : raw.slice(0, at);

  const parts = body.split(":");
  const [group = "", artifact = "", version = "", classifier = null] = parts;
  return {
    group,
    artifact,
    version,
    classifier,
    ext,
    /** group:artifact, the identity used to deduplicate classpath entries */
    key: `${group}:${artifact}`,
  };
}

/** `net.fabricmc:fabric-loader:0.16.10` -> `net/fabricmc/fabric-loader/0.16.10/fabric-loader-0.16.10.jar` */
export function libraryPath(name) {
  const c = splitCoordinate(name);
  if (!c.group || !c.artifact || !c.version) {
    throw new Error(`unusable Maven coordinate: ${name}`);
  }
  const file = `${c.artifact}-${c.version}${c.classifier ? `-${c.classifier}` : ""}.${c.ext}`;
  return `${c.group.replace(/\./g, "/")}/${c.artifact}/${c.version}/${file}`;
}

/** Numeric-ish version key used to rank two copies of the same artifact. */
export function versionKey(version) {
  return String(version)
    .split(/[.\-+_]/)
    .map((segment) => {
      const n = Number.parseInt(segment, 10);
      return Number.isNaN(n) ? 0 : n;
    });
}

export function compareVersionKeys(a, b) {
  const len = Math.max(a.length, b.length);
  for (let i = 0; i < len; i += 1) {
    const av = a[i] ?? 0;
    const bv = b[i] ?? 0;
    if (av !== bv) return av < bv ? -1 : 1;
  }
  return 0;
}

export function hasMainArtifact(library) {
  return Boolean(library?.downloads?.artifact?.url);
}

/** Artifact path from the manifest, falling back to the coordinate layout. */
export function artifactRelPath(library) {
  return library?.downloads?.artifact?.path ?? libraryPath(library?.name);
}
