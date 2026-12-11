/**
 * Target platforms the launcher can compute a plan or a command line for.
 *
 * A browser cannot tell reliably what architecture it is running on, and a user
 * often wants to prepare an instance for another machine, so the platform is an
 * explicit, switchable value rather than something sniffed once.
 */
export const PLATFORMS = {
  "windows-x64": { id: "windows-x64", os: "windows", arch: "x64", bits: 64, label: "Windows x64", javaArch: "amd64" },
  "windows-arm64": { id: "windows-arm64", os: "windows", arch: "arm64", bits: 64, label: "Windows ARM64", javaArch: "aarch64" },
  "windows-x86": { id: "windows-x86", os: "windows", arch: "x86", bits: 32, label: "Windows x86", javaArch: "x86" },
  "linux-x64": { id: "linux-x64", os: "linux", arch: "x64", bits: 64, label: "Linux x64", javaArch: "amd64" },
  "linux-arm64": { id: "linux-arm64", os: "linux", arch: "arm64", bits: 64, label: "Linux ARM64", javaArch: "aarch64" },
  "linux-arm32": { id: "linux-arm32", os: "linux", arch: "arm32", bits: 32, label: "Linux ARM32", javaArch: "arm" },
  "linux-x86": { id: "linux-x86", os: "linux", arch: "x86", bits: 32, label: "Linux x86", javaArch: "x86" },
  "osx-arm64": { id: "osx-arm64", os: "osx", arch: "arm64", bits: 64, label: "macOS Apple Silicon", javaArch: "aarch64" },
  "osx-x64": { id: "osx-x64", os: "osx", arch: "x64", bits: 64, label: "macOS Intel", javaArch: "amd64" },
};

export const DEFAULT_PLATFORM_ID = "windows-x64";

/** Resolve a platform id, falling back to the first entry. */
export function getPlatform(id) {
  return PLATFORMS[id] ?? PLATFORMS[DEFAULT_PLATFORM_ID];
}

/**
 * The environment a `rules` block is evaluated against. Feature flags are the
 * ones Minecraft's own launcher exposes; everything is off unless asked for.
 */
export function ruleEnv(platform, features = {}, osVersion = "") {
  return {
    os: platform.os,
    arch: platform.arch,
    bits: platform.bits,
    osVersion,
    features,
  };
}

export function classpathSeparator(os) {
  return os === "windows" ? ";" : ":";
}

/** Join a host-style base path with the POSIX-style paths the manifests use. */
export function joinPath(os, base, ...parts) {
  const sep = os === "windows" ? "\\" : "/";
  let out = String(base ?? "").replace(/[\\/]+$/, "");
  for (const part of parts) {
    const clean = String(part ?? "")
      .replace(/\\/g, "/")
      .replace(/^\/+/, "");
    if (!clean) continue;
    out += sep + clean.replace(/\//g, sep);
  }
  return out;
}

/** Quote one argument for a copy-pasteable command line. */
export function quoteCommandArg(os, arg) {
  const value = String(arg);
  if (os === "windows") {
    if (value === "") return '""';
    if (!/[\s"&|<>^%]/.test(value)) return value;
    return `"${value.replace(/"/g, '\\"')}"`;
  }
  if (value === "") return "''";
  if (/^[A-Za-z0-9_@%+=:,./-]+$/.test(value)) return value;
  return `'${value.replace(/'/g, `'\\''`)}'`;
}

export function formatCommand(os, args) {
  return args.map((arg) => quoteCommandArg(os, arg)).join(" ");
}
