/**
 * Port of `packages/oneclient_mc/src/arguments.rs` (plus the JVM tuning half of
 * the same file). Everything that turns a version manifest into an argv array
 * lives here so the browser preview and the bridge command agree byte for byte.
 */
import { joinPath, classpathSeparator } from "./platform.js";
import { rulesAllow } from "./rules.js";
import { splitCoordinate, compareVersionKeys, libraryPath, versionKey } from "./maven.js";

export const LAUNCHER_NAME = "OneClient Web";
export const LAUNCHER_VERSION = "1.0.0";
/** Public client id from oneclient_common/src/constants.rs */
export const MICROSOFT_CLIENT_ID = "9419b7ee-1448-4d1b-b52a-550d8f36ab56";

/** The Rust code splits multi-word arguments by swapping spaces for this. */
const DUMMY_REPLACE_NEWLINE = "\n";

const ZGC_MIN_JAVA = 21;
const COMPACT_HEADERS_MIN_JAVA = 24;
const ZGC_MIN_HEAP_MB = 8192;
const ZGC_RAM_PER_HEAP = 3;
/** Matches the limit in Poly+'s JvmAdvisor */
const ZGC_MIN_CORES = 12;
const INITIAL_HEAP_MB = 512;

const COLLECTOR_NAMES = [
  "UseG1GC",
  "UseZGC",
  "UseShenandoahGC",
  "UseParallelGC",
  "UseParallelOldGC",
  "UseConcMarkSweepGC",
  "UseSerialGC",
  "UseEpsilonGC",
];

const FLAG_JAVA_RANGE = [
  ["UseCompactObjectHeaders", COMPACT_HEADERS_MIN_JAVA, Number.POSITIVE_INFINITY],
  ["ZGenerational", ZGC_MIN_JAVA, 25],
];

/** Whitespace-separated, double quotes for values containing spaces. */
export function splitCustomArgs(raw) {
  const args = [];
  let current = "";
  let quoted = false;
  let started = false;

  for (const ch of String(raw ?? "")) {
    if (ch === '"') {
      quoted = !quoted;
      started = true;
    } else if (/\s/.test(ch) && !quoted) {
      if (started) {
        args.push(current);
        current = "";
        started = false;
      }
    } else {
      current += ch;
      started = true;
    }
  }
  if (started) args.push(current);
  return args;
}

export function isCollectorFlag(arg) {
  return arg.startsWith("-XX:") && COLLECTOR_NAMES.some((name) => arg.includes(name));
}

export function is64Bit(javaArch) {
  return ["amd64", "x86_64", "x64", "aarch64", "arm64", "ppc64le", "s390x", "riscv64"].includes(javaArch);
}

/** True when the JVM this machine runs knows the flag. */
export function flagSupported(arg, javaMajor) {
  if (!arg.startsWith("-XX:")) return true;
  const name = arg
    .slice(4)
    .replace(/^[+-]+/, "")
    .split("=")[0];
  return FLAG_JAVA_RANGE.every(([gated, min, max]) => name !== gated || (javaMajor >= min && javaMajor <= max));
}

/**
 * Port of `performance_flags`. Picks a collector the runtime can actually load:
 * generational ZGC only on big heaps with enough RAM and cores, G1 everywhere
 * else from Java 8 up, and nothing at all on a 7 runtime.
 */
export function performanceFlags({
  javaMajor,
  javaArch,
  memoryMb,
  totalRamMb = 16384,
  cpuCores = 8,
  customArgs = [],
}) {
  const flags = [`-Xms${Math.min(memoryMb, INITIAL_HEAP_MB)}M`];

  const collectorChosen = customArgs.some(isCollectorFlag);

  const useZgc =
    !collectorChosen &&
    javaMajor >= ZGC_MIN_JAVA &&
    is64Bit(javaArch) &&
    cpuCores >= ZGC_MIN_CORES &&
    memoryMb >= ZGC_MIN_HEAP_MB &&
    Math.trunc(totalRamMb / ZGC_RAM_PER_HEAP) >= memoryMb;

  const useG1 = !collectorChosen && !useZgc && javaMajor >= 8;
  const compactHeaders = javaMajor >= COMPACT_HEADERS_MIN_JAVA && is64Bit(javaArch);

  if (compactHeaders && javaMajor === 24) {
    flags.push("-XX:+UnlockExperimentalVMOptions");
  }

  if (useZgc) {
    flags.push("-XX:+UseZGC");
    if (javaMajor <= 22) flags.push("-XX:+ZGenerational");
    const heapChosen = customArgs.some(
      (arg) =>
        arg.startsWith("-Xmx") ||
        arg.startsWith("-XX:MaxHeapSize=") ||
        arg.startsWith("-XX:SoftMaxHeapSize="),
    );
    if (!heapChosen) flags.push(`-XX:SoftMaxHeapSize=${Math.floor(memoryMb / 2)}M`);
  } else if (useG1) {
    flags.push("-XX:+UseG1GC");
    flags.push("-XX:+ParallelRefProcEnabled");
    flags.push("-XX:MaxGCPauseMillis=50");
    flags.push("-XX:+ExplicitGCInvokesConcurrent");
  }

  if (compactHeaders) flags.push("-XX:+UseCompactObjectHeaders");

  return flags;
}

/** Substitute `${...}` placeholders in a JVM argument. */
export function parseJavaArgument(argument, ctx) {
  // The Rust launcher strips whitespace before substituting, so a classpath or
  // natives directory containing spaces survives but literal spaces in flags do not.
  const compact = String(argument).replace(/\s+/g, "");
  return compact
    .replaceAll("${natives_directory}", ctx.nativesDir)
    .replaceAll("${library_directory}", ctx.librariesDir)
    .replaceAll("${classpath_separator}", classpathSeparator(ctx.os))
    .replaceAll("${launcher_name}", ctx.launcherName ?? LAUNCHER_NAME)
    .replaceAll("${launcher_version}", ctx.launcherVersion ?? LAUNCHER_VERSION)
    .replaceAll("${version_name}", ctx.versionId ?? "")
    .replaceAll("${classpath}", ctx.classpath ?? "");
}

/** Substitute `${...}` placeholders in a game argument. */
export function parseMinecraftArgument(argument, ctx) {
  const session = ctx.session ?? {};
  const uuid = String(session.uuid ?? "").replaceAll("-", "");
  const resolution = ctx.resolution ?? { width: 854, height: 480 };

  let out = String(argument)
    .replaceAll("${accessToken}", session.accessToken ?? "0")
    .replaceAll("${auth_access_token}", session.accessToken ?? "0")
    .replaceAll("${auth_session}", session.accessToken ?? "0")
    .replaceAll("${auth_player_name}", session.username ?? "Player")
    .replaceAll("${auth_xuid}", session.xuid ?? "0")
    .replaceAll("${auth_uuid}", uuid)
    .replaceAll("${uuid}", uuid)
    .replaceAll("${clientid}", session.clientId ?? MICROSOFT_CLIENT_ID)
    .replaceAll("${user_properties}", "{}")
    .replaceAll("${user_type}", session.userType ?? "msa")
    .replaceAll("${version_name}", ctx.versionId ?? "")
    .replaceAll("${assets_index_name}", ctx.assetIndexId ?? "")
    .replaceAll("${game_directory}", ctx.gameDir ?? "")
    .replaceAll("${assets_root}", ctx.assetsDir ?? "")
    .replaceAll("${game_assets}", ctx.legacyAssetsDir ?? ctx.assetsDir ?? "")
    .replaceAll("${version_type}", ctx.versionType ?? "release")
    .replaceAll("${resolution_width}", String(resolution.width))
    .replaceAll("${resolution_height}", String(resolution.height));

  if (ctx.quickPlay) {
    for (const [key, value] of Object.entries(ctx.quickPlay)) {
      out = out.replaceAll(`\${${key}}`, value ?? "");
    }
  }
  return out;
}

function parseArguments(argumentList, parsed, parse, env) {
  for (const argument of argumentList ?? []) {
    if (typeof argument === "string") {
      const substituted = parse(argument.replaceAll(" ", DUMMY_REPLACE_NEWLINE));
      parsed.push(...substituted.split(DUMMY_REPLACE_NEWLINE));
      continue;
    }
    if (!argument || typeof argument !== "object") continue;
    if (!rulesAllow(argument.rules, env)) continue;

    // A ruled value is always one argument: only the plain-string form above is
    // split on spaces, so a value such as "My World" stays intact.
    const values = Array.isArray(argument.value) ? argument.value : [argument.value];
    for (const value of values) {
      if (typeof value !== "string") continue;
      parsed.push(parse(value));
    }
  }
}

/** Port of `retain_arguments`: the callback sees an option and its value. */
export function retainArguments(args, keep) {
  const kept = [];
  for (let i = 0; i < args.length; i += 1) {
    const token = args[i];
    if (!token.startsWith("--")) {
      kept.push(token);
      continue;
    }
    let value;
    if (i + 1 < args.length && !args[i + 1].startsWith("--")) {
      value = args[i + 1];
      i += 1;
    }
    if (keep(token, value)) {
      kept.push(token);
      if (value !== undefined) kept.push(value);
    }
  }
  return kept;
}

export function dropRepeatedArguments(args) {
  const seen = new Set();
  return retainArguments(args, (option, value) => {
    const key = `${option}\u0000${value ?? ""}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** Port of `append_profile_game_arguments`. */
export function appendProfileGameArguments(args, forceFullscreen, gameArgs) {
  const out = [...args];
  if (forceFullscreen) out.push("--fullscreen");

  const extra = splitCustomArgs(gameArgs);
  const filtered = retainArguments(out, (option) => option === "--tweakClass" || !extra.includes(option));
  filtered.push(...extra);
  return filtered;
}

/**
 * Port of `java_arguments`: the version's own JVM arguments, the natives and
 * classpath fallbacks, the tuned collector flags, the heap, then user flags.
 */
export function javaArguments({
  argumentList,
  nativesDir,
  librariesDir,
  classpath,
  versionId,
  memoryMb,
  customArgs = "",
  os,
  javaMajor,
  javaArch,
  totalRamMb,
  cpuCores,
  launcherName,
  launcherVersion,
  loggingArgument,
  env,
  settings,
}) {
  const parsed = [];
  parseArguments(
    argumentList,
    parsed,
    (value) =>
      parseJavaArgument(value, {
        nativesDir,
        librariesDir,
        classpath,
        versionId,
        os,
        launcherName,
        launcherVersion,
      }),
    env,
  );

  if (!parsed.some((arg) => arg.startsWith("-Djava.library.path="))) {
    parsed.push(`-Djava.library.path=${nativesDir}`);
  }
  if (!parsed.some((arg) => arg === "-cp" || arg === "-classpath")) {
    parsed.push("-cp");
    parsed.push(classpath);
  }

  const custom = splitCustomArgs(customArgs);
  const supported = custom.filter((arg) => flagSupported(arg, javaMajor));
  const dropped = custom.filter((arg) => !supported.includes(arg));

  parsed.push(
    ...performanceFlags({
      javaMajor,
      javaArch,
      memoryMb,
      totalRamMb,
      cpuCores,
      customArgs: supported,
    }),
  );

  if (javaMajor >= 21) parsed.push("--add-modules=jdk.incubator.vector");

  parsed.push(`-Xmx${memoryMb}M`);
  parsed.push(...supported);

  if (loggingArgument) parsed.push(loggingArgument);

  if (settings?.quirks) {
    // Forge-era launches need this on macOS and it is harmless elsewhere only
    // when absent; the Rust launcher lets the manifest's own rules add it.
  }

  return { args: parsed, droppedFlags: dropped };
}

/** Port of `minecraft_arguments`. */
export function minecraftArguments({
  argumentList,
  legacyArguments,
  session,
  versionId,
  assetIndexId,
  gameDir,
  assetsDir,
  versionType,
  resolution,
  env,
  legacyAssetsDir,
  quickPlay,
}) {
  const parsed = [];
  const ctx = {
    session,
    versionId,
    assetIndexId,
    gameDir,
    assetsDir,
    versionType,
    resolution,
    legacyAssetsDir,
    quickPlay,
  };

  // A legacy version states its arguments as one string; a loader merged on top
  // adds a list, and the game needs both, in that order.
  if (legacyArguments) {
    for (const arg of String(legacyArguments).split(" ")) {
      parsed.push(parseMinecraftArgument(arg, ctx));
    }
    if (!parsed.includes("--width")) {
      parsed.push("--width", String(resolution.width), "--height", String(resolution.height));
    }
  }

  if (argumentList) {
    parseArguments(argumentList, parsed, (value) => parseMinecraftArgument(value, ctx), env);
  }

  return dropRepeatedArguments(parsed);
}

const ASM_SLOT = "org.ow2.asm:asm";
const LEGACY_ASM_BUNDLES = new Set([
  "org.ow2.asm:asm-all",
  "org.ow2.asm:asm-debug-all",
  "asm:asm-all",
  "asm:asm-debug-all",
]);

/**
 * Port of `classpaths`. Two copies of the same Maven artifact are collapsed and
 * a legacy `asm-all` bundle loses to the split modules Fabric expects, because
 * duplicating `org/objectweb/asm/ClassReader.class` aborts a modded launch.
 */
export function classpaths({ libraries, librariesDir, clientJar, env, os, exists }) {
  const chosen = new Map();

  for (const library of libraries ?? []) {
    if (library.rules && !rulesAllow(library.rules, env)) continue;
    if (library.includeInClasspath === false || library.include_in_classpath === false) continue;
    // A loader library may only declare a Maven base URL + checksum instead of
    // a resolved download, so fall back to the coordinate's own path layout.
    const artifact = library.downloads?.artifact;
    const relPath = artifact?.path ?? (library.url ? libraryPath(library.name) : null);
    if (!relPath) continue;

    const coordinate = splitCoordinate(library.name);
    const bundled = LEGACY_ASM_BUNDLES.has(coordinate.key);
    const slot = bundled ? ASM_SLOT : coordinate.key;
    const rank = [bundled ? 0 : 1, ...versionKey(coordinate.version)];

    const existing = chosen.get(slot);
    if (existing) {
      const primary = existing.rank[0] - rank[0];
      const secondary =
        existing.rank[0] === rank[0] ? compareVersionKeys(existing.rank.slice(1), rank.slice(1)) : 0;
      if (primary > 0 || (primary === 0 && secondary >= 0)) continue;
    }

    chosen.set(slot, {
      rank,
      name: library.name,
      relPath,
    });
  }

  const entries = [];
  for (const item of chosen.values()) {
    const rel = item.relPath ?? null;
    if (!rel) continue;
    entries.push(joinPath(os, librariesDir, rel));
  }

  // Modern LWJGL 3 ships its .dll files inside a platform-classifier jar and
  // extracts them at runtime. resolveVersion() expands those classifiers into
  // ordinary library entries whose coordinate ends in ":natives-…"; they must
  // stay on the classpath or the game dies with "Failed to locate library:
  // lwjgl.dll". Their rules already select the current OS and architecture.
  for (const library of libraries ?? []) {
    if (!/:natives(?:-|$)/.test(library.name)) continue;
    if (library.rules && !rulesAllow(library.rules, env)) continue;
    const suffix = library.name.split(":natives-")[1] ?? "";
    const expected =
      os === "windows"
        ? env.arch === "arm64"
          ? "windows-arm64"
          : env.arch === "x86"
            ? "windows-x86"
            : "windows"
        : os === "osx"
          ? env.arch === "arm64"
            ? "macos-arm64"
            : "macos"
          : env.arch === "arm64"
            ? "linux-arm64"
            : env.arch === "arm32"
              ? "linux-arm32"
              : "linux";
    if (suffix !== expected) continue;
    const download = library.downloads?.artifact;
    if (!download?.path) continue;
    const entry = joinPath(os, librariesDir, download.path);
    if (!entries.includes(entry)) entries.push(entry);
  }

  if (clientJar) entries.push(clientJar);

  const missing = exists ? entries.filter((path) => !exists(path)) : [];
  return {
    classpath: entries.join(classpathSeparator(os)),
    entries,
    missing,
  };
}
