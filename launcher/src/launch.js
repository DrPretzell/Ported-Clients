/**
 * Turns a resolved version into the argv the JVM would run. This is the same
 * assembly the Rust launcher performs in `oneclient_core/src/game/launch.rs`
 * and `oneclient_mc/src/arguments.rs`, minus the process spawn itself.
 */
import {
  LAUNCHER_NAME,
  LAUNCHER_VERSION,
  appendProfileGameArguments,
  classpaths,
  javaArguments,
  minecraftArguments,
} from "./args.js";
import { formatCommand, ruleEnv } from "./platform.js";
import { requiredJavaMajor } from "./javaVersion.js";

export function launchFeatures(settings = {}) {
  return {
    is_demo_user: settings.demo === true,
    has_custom_resolution: settings.customResolution === true,
    has_quick_plays_support: false,
    is_quick_play_singleplayer: false,
    is_quick_play_multiplayer: false,
    is_quick_play_realms: false,
  };
}

/**
 * @param {object} options
 * @param {object} options.version   resolved version JSON
 * @param {object} options.platform  target platform descriptor
 * @param {object} options.dirs      absolute directories + client jar + log config
 * @param {object} options.session   player session (Microsoft or offline)
 * @param {object} options.settings  memory, resolution, extra arguments
 * @param {object} options.java      java path/major/arch plus host RAM and cores
 * @param {(path:string)=>boolean} [options.exists]  presence probe for classpath entries
 */
export function buildLaunch({ version, platform, dirs, session, settings = {}, java = {}, exists }) {
  const env = ruleEnv(platform, launchFeatures(settings));

  const cp = classpaths({
    libraries: version.libraries ?? [],
    librariesDir: dirs.librariesDir,
    clientJar: dirs.clientJar,
    env,
    os: platform.os,
    exists,
  });

  const logArgument = version.logging?.client?.argument
    ? version.logging.client.argument.replaceAll("${path}", dirs.logConfig ?? "")
    : undefined;

  const jvm = javaArguments({
    argumentList: version.arguments?.jvm,
    nativesDir: dirs.nativesDir,
    librariesDir: dirs.librariesDir,
    classpath: cp.classpath,
    versionId: version.id,
    memoryMb: settings.memoryMb ?? 4096,
    customArgs: settings.jvmArgs ?? "",
    os: platform.os,
    javaMajor: java.major ?? requiredJavaMajor(version),
    javaArch: java.arch ?? platform.javaArch,
    totalRamMb: java.totalRamMb ?? 16384,
    cpuCores: java.cpuCores ?? 8,
    launcherName: LAUNCHER_NAME,
    launcherVersion: LAUNCHER_VERSION,
    loggingArgument: logArgument,
    env,
    settings,
  });

  let game = minecraftArguments({
    argumentList: version.arguments?.game,
    legacyArguments: version.minecraftArguments,
    session,
    versionId: version.id,
    assetIndexId: version.assets ?? version.assetIndex?.id,
    gameDir: dirs.gameDir,
    assetsDir: dirs.assetsDir,
    versionType: version.type ?? "release",
    resolution: {
      width: settings.width ?? 854,
      height: settings.height ?? 480,
    },
    env,
    legacyAssetsDir: dirs.legacyAssetsDir,
  });

  game = appendProfileGameArguments(game, settings.fullscreen === true, settings.gameArgs ?? "");

  const mainClass = version.mainClass ?? "net.minecraft.client.main.Main";
  const args = [java.path ?? "java", ...jvm.args, mainClass, ...game];

  return {
    args,
    commandLine: formatCommand(platform.os, args),
    mainClass,
    classpath: cp.classpath,
    classpathEntries: cp.entries,
    missing: cp.missing,
    jvmArgs: jvm.args,
    gameArgs: game,
    droppedFlags: jvm.droppedFlags,
    javaMajor: java.major ?? requiredJavaMajor(version),
  };
}
