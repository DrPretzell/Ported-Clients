import { describe, expect, test } from "bun:test";
import {
  appendProfileGameArguments,
  classpaths,
  dropRepeatedArguments,
  flagSupported,
  isCollectorFlag,
  javaArguments,
  minecraftArguments,
  parseMinecraftArgument,
  performanceFlags,
  splitCustomArgs,
} from "../../src/args.js";
import { getPlatform, ruleEnv } from "../../src/platform.js";
import { libraryPath } from "../../src/maven.js";

const windows = getPlatform("windows-x64");
const env = ruleEnv(windows, {});

const flags = (javaMajor, javaArch, memoryMb) =>
  performanceFlags({ javaMajor, javaArch, memoryMb, totalRamMb: 65536, cpuCores: 16, customArgs: [] });

const custom = (raw) => splitCustomArgs(raw);

const artifact = (name) => ({
  name,
  downloads: { artifact: { path: libraryPath(name), url: `https://example.invalid/${name}.jar` } },
});

describe("custom argument splitting (port of split_custom_args)", () => {
  test("blank input contributes nothing", () => {
    expect(splitCustomArgs("")).toEqual([]);
    expect(splitCustomArgs("   \t ")).toEqual([]);
  });

  test("each flag becomes its own argument", () => {
    expect(splitCustomArgs("-XX:+UseG1GC  -Xms2G")).toEqual(["-XX:+UseG1GC", "-Xms2G"]);
  });

  test("quotes hold a value with spaces together", () => {
    expect(splitCustomArgs('-Dname="My Server" -Xss1M')).toEqual(["-Dname=My Server", "-Xss1M"]);
  });

  test("an empty quoted value survives", () => {
    expect(splitCustomArgs('-Dempty=""')).toEqual(["-Dempty="]);
  });
});

describe("JVM tuning (port of performance_flags)", () => {
  test("Java 8 gets G1 and a 512 MB start", () => {
    const j8 = flags(8, "amd64", 4096);
    expect(j8[0]).toBe("-Xms512M");
    expect(j8).toContain("-XX:+UseG1GC");
  });

  test("versions that predate generational ZGC still get a tuned collector", () => {
    for (const major of [9, 11, 17, 20]) {
      const list = flags(major, "amd64", 4096);
      expect(list).toContain("-XX:+UseG1GC");
      expect(list.some((flag) => flag.includes("UseZGC"))).toBe(false);
    }
  });

  test("a 32-bit runtime never gets ZGC or compact headers", () => {
    for (const arch of ["x86", "arm", "i386", "unknown"]) {
      const list = flags(25, arch, 16384);
      expect(list.some((flag) => flag.includes("UseZGC"))).toBe(false);
      expect(list).not.toContain("-XX:+UseCompactObjectHeaders");
      expect(list).toContain("-XX:+UseG1GC");
    }
  });

  test("a small heap gets G1 rather than ZGC", () => {
    for (const memory of [2048, 4096, 8191]) {
      const list = flags(21, "amd64", memory);
      expect(list.some((flag) => flag.includes("UseZGC"))).toBe(false);
      expect(list).toContain("-XX:+UseG1GC");
    }
  });

  test("a large heap gets generational ZGC and a soft max", () => {
    const list = flags(21, "amd64", 8192);
    expect(list).toContain("-XX:+UseZGC");
    expect(list).toContain("-XX:SoftMaxHeapSize=4096M");
    expect(list).not.toContain("-XX:+UseG1GC");
  });

  test("a large heap without spare RAM gets G1", () => {
    for (const [memory, total] of [
      [8192, 16384],
      [8806, 17408],
      [12288, 32000],
    ]) {
      const list = performanceFlags({
        javaMajor: 25,
        javaArch: "amd64",
        memoryMb: memory,
        totalRamMb: total,
        cpuCores: 16,
        customArgs: [],
      });
      expect(list.some((flag) => flag.includes("UseZGC"))).toBe(false);
      expect(list).toContain("-XX:+UseG1GC");
    }
  });

  test("a low core count gets G1", () => {
    const eleven = performanceFlags({
      javaMajor: 21,
      javaArch: "amd64",
      memoryMb: 16384,
      totalRamMb: 65536,
      cpuCores: 11,
      customArgs: [],
    });
    expect(eleven.some((flag) => flag.includes("UseZGC"))).toBe(false);

    const twelve = performanceFlags({
      javaMajor: 21,
      javaArch: "amd64",
      memoryMb: 16384,
      totalRamMb: 65536,
      cpuCores: 12,
      customArgs: [],
    });
    expect(twelve).toContain("-XX:+UseZGC");
  });

  test("a collector in the custom arguments replaces ours", () => {
    for (const arg of [
      "-XX:+UseG1GC",
      "-XX:+UseZGC",
      "-XX:+UseSerialGC",
      "-XX:+UseShenandoahGC",
      "-XX:-UseG1GC",
    ]) {
      const list = performanceFlags({
        javaMajor: 21,
        javaArch: "amd64",
        memoryMb: 16384,
        totalRamMb: 65536,
        cpuCores: 16,
        customArgs: custom(arg),
      });
      expect(list.some((flag) => isCollectorFlag(flag))).toBe(false);
      expect(list).toEqual(["-Xms512M"]);
    }
  });

  test("a custom heap limit drops our soft max", () => {
    for (const arg of ["-Xmx2048M", "-XX:MaxHeapSize=2g", "-XX:SoftMaxHeapSize=1g"]) {
      const list = performanceFlags({
        javaMajor: 21,
        javaArch: "amd64",
        memoryMb: 16384,
        totalRamMb: 65536,
        cpuCores: 16,
        customArgs: custom(arg),
      });
      expect(list).toContain("-XX:+UseZGC");
      expect(list.some((flag) => flag.startsWith("-XX:SoftMaxHeapSize"))).toBe(false);
    }
  });

  test("compact headers arrive on Java 24 with the unlock first", () => {
    const list = flags(24, "amd64", 4096);
    const unlock = list.indexOf("-XX:+UnlockExperimentalVMOptions");
    const compact = list.indexOf("-XX:+UseCompactObjectHeaders");
    expect(unlock).toBeGreaterThan(-1);
    expect(compact).toBeGreaterThan(unlock);

    expect(flags(23, "amd64", 4096)).not.toContain("-XX:+UseCompactObjectHeaders");
    expect(flags(25, "amd64", 16384)).toContain("-XX:+UseCompactObjectHeaders");
    expect(flags(25, "amd64", 16384)).not.toContain("-XX:+UnlockExperimentalVMOptions");
  });

  test("ZGenerational is asked for only before Java 23", () => {
    expect(flags(21, "amd64", 16384)).toContain("-XX:+ZGenerational");
    expect(flags(22, "aarch64", 16384)).toContain("-XX:+ZGenerational");
    expect(flags(23, "amd64", 16384)).not.toContain("-XX:+ZGenerational");
  });

  test("a tiny profile never starts above its ceiling", () => {
    expect(flags(21, "amd64", 256)[0]).toBe("-Xms256M");
  });

  test("a Java 7 runtime is left untouched", () => {
    expect(flags(7, "amd64", 4096)).toEqual(["-Xms512M"]);
  });

  test("flags newer than the runtime are rejected", () => {
    expect(flagSupported("-XX:+UseCompactObjectHeaders", 21)).toBe(false);
    expect(flagSupported("-XX:+UseCompactObjectHeaders", 24)).toBe(true);
    expect(flagSupported("-XX:+ZGenerational", 17)).toBe(false);
    expect(flagSupported("-XX:+ZGenerational", 21)).toBe(true);
    expect(flagSupported("-XX:+ZGenerational", 25)).toBe(true);
    expect(flagSupported("-XX:+ZGenerational", 26)).toBe(false);
    expect(flagSupported("-XX:+UnlockExperimentalVMOptions", 8)).toBe(true);
    expect(flagSupported("-Dfoo=UseCompactObjectHeaders", 8)).toBe(true);
  });
});

describe("argument templates (port of parse_*_argument)", () => {
  const session = {
    username: "Steve",
    uuid: "069a79f4-44e9-4726-a5be-fca90e38aaf5",
    accessToken: "token-123",
    xuid: "42",
    userType: "msa",
  };

  test("game placeholders are substituted", () => {
    const value = parseMinecraftArgument("--accessToken ${auth_access_token} --uuid ${auth_uuid}", {
      session,
      versionId: "1.20.1",
      assetIndexId: "5",
      gameDir: "C:\\games\\instance",
      assetsDir: "C:\\games\\assets",
      versionType: "release",
      resolution: { width: 1280, height: 720 },
    });
    expect(value).toBe("--accessToken token-123 --uuid 069a79f444e94726a5befca90e38aaf5");
  });

  test("a legacy argument string is split before substitution", () => {
    const args = minecraftArguments({
      legacyArguments: "--username ${auth_player_name} --gameDir ${game_directory}",
      session,
      versionId: "1.5.2",
      assetIndexId: "legacy",
      gameDir: "C:\\games\\My Instance",
      assetsDir: "C:\\games\\assets",
      versionType: "release",
      resolution: { width: 1280, height: 720 },
      env,
    });
    expect(args).toContain("C:\\games\\My Instance");
    expect(args).toContain("--width");
    expect(args).toContain("1280");
  });

  test("an option/value pair that repeats exactly is dropped", () => {
    expect(
      dropRepeatedArguments(["--width", "854", "--height", "480", "--width", "854"]),
    ).toEqual(["--width", "854", "--height", "480"]);
  });

  test("the same option with a different value is kept (the Rust key is the pair)", () => {
    expect(dropRepeatedArguments(["--username", "Steve", "--username", "Alex"])).toEqual([
      "--username",
      "Steve",
      "--username",
      "Alex",
    ]);
  });

  test("profile arguments replace ours except --tweakClass", () => {
    const args = ["--username", "Steve", "--width", "854", "--height", "480"].map(String);
    const merged = appendProfileGameArguments(args, true, "--tracy  --tracyNoImages --width 1920 --fullscreen");
    expect(merged).toEqual([
      "--username",
      "Steve",
      "--height",
      "480",
      "--tracy",
      "--tracyNoImages",
      "--width",
      "1920",
      "--fullscreen",
    ]);
  });
});

describe("classpath resolution (port of classpaths)", () => {
  const exists = () => true;

  test("a legacy asm bundle loses to the split modules", () => {
    const libraries = [
      artifact("org.ow2.asm:asm-all:4.1"),
      artifact("org.ow2.asm:asm:9.10.1"),
      artifact("org.ow2.asm:asm-tree:9.10.1"),
      artifact("net.minecraft:launchwrapper:1.5"),
    ];
    const result = classpaths({ libraries, librariesDir: "/libs", clientJar: "/libs/client.jar", env, os: "linux", exists });
    expect(result.classpath).not.toContain("asm-all-4.1.jar");
    expect(result.classpath).toContain("asm-9.10.1.jar");
    expect(result.classpath).toContain("asm-tree-9.10.1.jar");
    expect(result.classpath).toContain("launchwrapper-1.5.jar");
    expect(result.classpath.endsWith("client.jar")).toBe(true);
  });

  test("a legacy bundle stays when nothing supersedes it", () => {
    const libraries = [artifact("org.ow2.asm:asm-all:4.1"), artifact("net.minecraft:launchwrapper:1.5")];
    const result = classpaths({ libraries, librariesDir: "/libs", clientJar: "/libs/client.jar", env, os: "linux", exists });
    expect(result.classpath).toContain("asm-all-4.1.jar");
  });

  test("a newer bundle does not outrank an older split module", () => {
    const libraries = [artifact("org.ow2.asm:asm-debug-all:5.2"), artifact("org.ow2.asm:asm:5.0.3")];
    const result = classpaths({ libraries, librariesDir: "/libs", clientJar: "/libs/client.jar", env, os: "linux", exists });
    expect(result.classpath).not.toContain("asm-debug-all");
    expect(result.classpath).toContain("asm-5.0.3.jar");
  });

  test("a ruled-out platform library never reaches the classpath", () => {
    const libraries = [
      artifact("org.lwjgl:lwjgl:3.3.1"),
      { ...artifact("ca.weblite:java-objc-bridge:1.1"), rules: [{ action: "allow", os: { name: "osx" } }] },
    ];
    const result = classpaths({ libraries, librariesDir: "/libs", clientJar: "/libs/client.jar", env, os: "linux", exists });
    expect(result.classpath).toContain("lwjgl-3.3.1.jar");
    expect(result.classpath).not.toContain("java-objc-bridge");
  });

  test("missing jars are reported instead of silently skipped", () => {
    const libraries = [artifact("net.fabricmc:fabric-loader:0.16.10")];
    const result = classpaths({
      libraries,
      librariesDir: "/libs",
      clientJar: "/libs/client.jar",
      env,
      os: "linux",
      exists: (path) => !path.includes("fabric-loader"),
    });
    expect(result.missing).toHaveLength(1);
    expect(result.missing[0]).toContain("fabric-loader-0.16.10.jar");
  });

  test("a loader library with only a Maven base still resolves", () => {
    const libraries = [
      {
        name: "net.fabricmc:intermediary:1.20.1",
        url: "https://maven.fabricmc.net/",
        sha1: "abc",
        size: 10,
      },
    ];
    const result = classpaths({
      libraries,
      librariesDir: "/libs",
      clientJar: "/libs/client.jar",
      env,
      os: "linux",
      exists,
    });
    expect(result.classpath).toContain("/libs/net/fabricmc/intermediary/1.20.1/intermediary-1.20.1.jar");
  });

  test("Windows uses a semicolon separator", () => {
    const result = classpaths({
      libraries: [artifact("org.lwjgl:lwjgl:3.3.1")],
      librariesDir: "C:\\libs",
      clientJar: "C:\\libs\\client.jar",
      env,
      os: "windows",
      exists,
    });
    expect(result.classpath).toContain(";");
    expect(result.classpath).toContain("C:\\libs\\org\\lwjgl\\lwjgl\\3.3.1\\lwjgl-3.3.1.jar");
  });
});

describe("JVM argument assembly (port of java_arguments)", () => {
  test("a version without arguments still gets a classpath and natives path", () => {
    const { args } = javaArguments({
      argumentList: undefined,
      nativesDir: "/natives",
      librariesDir: "/libs",
      classpath: "/libs/client.jar",
      versionId: "1.5.2",
      memoryMb: 2048,
      customArgs: "",
      os: "linux",
      javaMajor: 21,
      javaArch: "amd64",
      totalRamMb: 16384,
      cpuCores: 8,
      env,
    });

    expect(args).toContain("-cp");
    expect(args).toContain("/libs/client.jar");
    expect(args.some((arg) => arg.startsWith("-Djava.library.path="))).toBe(true);
    expect(args).toContain("-Xmx2048M");
    expect(args).toContain("--add-modules=jdk.incubator.vector");
  });

  test("a loader's OS-ruled flag only reaches the JVM on that OS", () => {
    const argumentList = [
      "-Dfabric.fixPackageAccess=true",
      { rules: [{ action: "allow", os: { name: "osx" } }], value: "-XstartOnFirstThread" },
    ];
    const windowsArgs = javaArguments({
      argumentList,
      nativesDir: "/natives",
      librariesDir: "/libs",
      classpath: "/libs/client.jar",
      versionId: "1.8.9",
      memoryMb: 2048,
      customArgs: "",
      os: "windows",
      javaMajor: 21,
      javaArch: "amd64",
      totalRamMb: 16384,
      cpuCores: 8,
      env: ruleEnv(windows, {}),
    }).args;
    expect(windowsArgs).toContain("-Dfabric.fixPackageAccess=true");
    expect(windowsArgs).not.toContain("-XstartOnFirstThread");

    const macArgs = javaArguments({
      argumentList,
      nativesDir: "/natives",
      librariesDir: "/libs",
      classpath: "/libs/client.jar",
      versionId: "1.8.9",
      memoryMb: 2048,
      customArgs: "",
      os: "osx",
      javaMajor: 21,
      javaArch: "aarch64",
      totalRamMb: 16384,
      cpuCores: 8,
      env: ruleEnv(getPlatform("osx-arm64"), {}),
    }).args;
    expect(macArgs).toContain("-XstartOnFirstThread");
  });

  test("an unsupported custom flag is reported and dropped", () => {
    const { args, droppedFlags } = javaArguments({
      argumentList: undefined,
      nativesDir: "/natives",
      librariesDir: "/libs",
      classpath: "/libs/client.jar",
      versionId: "1.20.1",
      memoryMb: 4096,
      customArgs: "-XX:+UseCompactObjectHeaders -Dkeep=1",
      os: "linux",
      javaMajor: 21,
      javaArch: "amd64",
      totalRamMb: 16384,
      cpuCores: 8,
      env,
    });
    expect(droppedFlags).toEqual(["-XX:+UseCompactObjectHeaders"]);
    expect(args).toContain("-Dkeep=1");
    expect(args).not.toContain("-XX:+UseCompactObjectHeaders");
  });
});
