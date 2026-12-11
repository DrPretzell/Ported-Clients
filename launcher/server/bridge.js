#!/usr/bin/env bun
/**
 * OneClient browser bridge.
 *
 * The browser client is the launcher: it resolves versions, evaluates rules,
 * builds plans and assembles command lines from `src/`. This local process adds
 * the four things a tab cannot do:
 *
 *   1. write files (install)
 *   2. exchange a Microsoft token (device-code flow)
 *   3. start a JVM (Java Edition)
 *   4. keep an imported Web Edition build on disk
 *
 * Run:  bun run dev   (or: bun run server/bridge.js)
 */
import { createHash } from "node:crypto";
import fsSync from "node:fs";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { applyFabric, loadFabricProfile, loadManifest, resolveVersion } from "../src/version.js";
import { buildPlan } from "../src/plan.js";
import { buildLaunch } from "../src/launch.js";
import { getPlatform, PLATFORMS } from "../src/platform.js";
import { MICROSOFT_CLIENT_ID } from "../src/args.js";
import { detectJavas, pickJava, probeJava } from "./java.js";
import { installJava, managedJavas } from "./javaRuntime.js";
import { completeLogin, pollDeviceCode, requestDeviceCode } from "./auth.js";
import { createPlusClient } from "./plus.js";
import { checkPlan, ensureInstalled } from "./installer.js";
import { redactArgs, spawnGame, spawnPathFor } from "./launcher.js";
import { loadAccounts, saveAccounts } from "./accounts.js";
import { createCachedFetch } from "./cache.js";
import { minecraftGameVersion } from "./gameVersion.js";
import { safeModName } from "./modName.js";
import { createWebEngine } from "./engine.js";
import { contentType } from "./mime.js";
import { readZipTextEntry } from "./zip.js";
import { discoverInstances, hostPlatformId, saveInstanceMeta } from "./instances.js";
import { readClientProfile, saveClientProfile } from "./clientProfile.js";
import { browserUrl, openClient } from "./open.js";
import {
  MOD_FILE,
  applyWardrobe,
  clearWardrobe,
  cosmeticJvmArgs,
  normalizeSelection,
} from "../cosmetics/wardrobe.js";

const VERSION = "2.11.0";
// `Number("")` and `Number("abc")` both have to fall back, or an empty PORT in
// the environment would bind a random port the client cannot be found on.
const PORT = Number(process.env.PORT) || 5177;
const HOST = process.env.HOST ?? "127.0.0.1";
// `bun run open` (or `bun server/bridge.js --open`) also shows the client in
// the default browser; plain `bun run dev` stays quiet.
const OPEN_CLIENT =
  process.argv.includes("--open") || ["1", "true", "yes"].includes(String(process.env.ONECLIENT_OPEN ?? "").toLowerCase());
// Keep the old default directory so an install made before the rename is not
// orphaned; new deployments can set ONECLIENT_WEB_HOME explicitly.
const ROOT = path.resolve(
  process.env.ONECLIENT_WEB_HOME ?? process.env.PRETZEL_HOME ?? path.join(os.homedir(), ".pretzel-client"),
);
const DIST_DIR = path.resolve(import.meta.dir, "..", "web", "dist");
// The wardrobe assets and the built mod ship beside the server, not in the data
// directory, so a launch can stage them without a network.
const APP_DIR = path.resolve(import.meta.dir, "..");
const HOST_RAM_MB = Math.round(os.totalmem() / 1024 / 1024);
const HOST_CORES = os.cpus()?.length ?? 8;

const paths = {
  libraries: path.join(ROOT, "libraries"),
  assets: path.join(ROOT, "assets"),
  versions: path.join(ROOT, "versions"),
  natives: path.join(ROOT, "natives"),
  instances: path.join(ROOT, "instances"),
  meta: path.join(ROOT, "meta"),
  webEngine: path.join(ROOT, "web-engine"),
  accountsFile: path.join(ROOT, "accounts.json"),
};

const metadataFetch = createCachedFetch({
  dir: paths.meta,
  log: (line) => console.log(`[cache] ${line}`),
});
const webEngine = createWebEngine(paths.webEngine);

// ---------------------------------------------------------------------------
// small helpers
// ---------------------------------------------------------------------------

const JSON_HEADERS = { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" };

function json(value, status = 200) {
  return new Response(JSON.stringify(value), { status, headers: JSON_HEADERS });
}

async function body(req) {
  try {
    return await req.json();
  } catch {
    return {};
  }
}

function safeInstanceId(id) {
  const cleaned = String(id ?? "default")
    .replace(/[^A-Za-z0-9_-]/g, "-")
    .slice(0, 64);
  return cleaned || "default";
}

function formatBytes(bytes) {
  if (!bytes) return "0 B";
  const units = ["B", "KB", "MB", "GB"];
  const exponent = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  return `${(bytes / 1024 ** exponent).toFixed(exponent === 0 ? 0 : 1)} ${units[exponent]}`;
}

// ---------------------------------------------------------------------------
// metadata (disk-cached, so an installed instance launches offline)
// ---------------------------------------------------------------------------

const VERSION_ARTS_URL = "https://data-v2.polyfrost.org/oneclient/versions/arts.json";
const VERSION_ARTS_BASE = "https://data-v2.polyfrost.org";
let versionArtsCache = null;
let versionArtsAt = 0;

/**
 * OneClient ships the same version-art manifest as the Rust launcher. Keep it
 * server-side so the browser does not have to depend on the asset host's CORS
 * policy, and so an offline launch can still use the last cached copy.
 */
async function getVersionArts() {
  if (versionArtsCache && Date.now() - versionArtsAt < 10 * 60_000) return versionArtsCache;
  const response = await metadataFetch(VERSION_ARTS_URL);
  if (!response.ok) throw new Error(`Version art manifest returned HTTP ${response.status}`);
  const manifest = await response.json();
  const arts = {};
  for (const [version, file] of Object.entries(manifest)) {
    if (typeof file === "string" && file.startsWith("/")) {
      arts[version] = `${VERSION_ARTS_BASE}${file}`;
    }
  }
  versionArtsCache = { arts };
  versionArtsAt = Date.now();
  return versionArtsCache;
}

let manifestCache = null;
let manifestAt = 0;

async function getManifest() {
  if (manifestCache && Date.now() - manifestAt < 5 * 60_000) return manifestCache;
  manifestCache = await loadManifest({ fetchImpl: metadataFetch });
  manifestAt = Date.now();
  return manifestCache;
}

const rawVersionCache = new Map();

async function getRawVersion(id) {
  if (rawVersionCache.has(id)) return rawVersionCache.get(id);
  const manifest = await getManifest();
  const entry = (manifest.versions ?? []).find((version) => version.id === id);
  if (!entry) throw new Error(`Version ${id} is not in Mojang's manifest`);
  const data = await metadataFetch(entry.url).then((response) => response.json());
  rawVersionCache.set(id, data);
  return data;
}

const resolvedCache = new Map();

async function resolveFor({ versionId, loader = "vanilla", loaderVersion = "" }) {
  if (!versionId) throw new Error("No Minecraft version selected");
  const key = `${versionId}|${loader}|${loaderVersion}`;
  if (resolvedCache.has(key)) return resolvedCache.get(key);

  const manifest = await getManifest();
  let version = await resolveVersion({ id: versionId, manifest, fetchImpl: metadataFetch });

  if (loader === "fabric") {
    if (!loaderVersion) throw new Error("Choose a Fabric loader version");
    const profile = await loadFabricProfile(versionId, loaderVersion, metadataFetch);
    version = applyFabric(version, profile, loaderVersion);
  }

  resolvedCache.set(key, version);
  return version;
}

async function planFor(request) {
  const platform = getPlatform(request.platformId);
  const version = await resolveFor(request);
  const plan = await buildPlan({ version, platform, fetchImpl: metadataFetch });
  plan.version = version;
  plan.platform = platform;
  return plan;
}

/** Plans are large because of the asset objects; the wire format trims them. */
function planSummary(plan) {
  return {
    versionId: plan.versionId,
    mainClass: plan.mainClass,
    type: plan.type,
    javaMajor: plan.javaMajor,
    assetIndex: plan.assetIndex
      ? { id: plan.assetIndex.id, count: plan.assetIndex.count, bytes: plan.assetIndex.bytes }
      : null,
    files: plan.files,
    totals: plan.totals,
    counts: plan.counts,
    warnings: plan.warnings,
    platform: { id: plan.platform.id, label: plan.platform.label },
  };
}

// ---------------------------------------------------------------------------
// accounts
// ---------------------------------------------------------------------------

let sessions = new Map();
try {
  sessions = await loadAccounts(paths.accountsFile);
} catch (error) {
  console.log(`[accounts] could not read saved sessions: ${error.message}`);
}

function publicSession(id, session) {
  return {
    id,
    // `name` is what the account cards and navbar read; `username` stays for
    // older browser state that still looks for the bridge field.
    name: session.username,
    username: session.username,
    uuid: session.uuid,
    expiresAt: session.expiresAt,
    owns: session.owns,
    kind: "microsoft",
  };
}

function listSessions() {
  return [...sessions.entries()]
    .filter(([, session]) => session.expiresAt > Date.now())
    .map(([id, session]) => publicSession(id, session));
}

// Plus tokens live only in this process, keyed by the Microsoft session. A
// bridge restart asks the player to connect Friends again; nothing is written
// to disk, so a stale social token never outlives the launcher session.
const plusClients = new Map();

function plusClient(sessionId) {
  let client = plusClients.get(sessionId);
  if (!client) {
    client = createPlusClient();
    plusClients.set(sessionId, client);
  }
  return client;
}

function plusAccount(sessionId) {
  if (!sessionId) throw new Error("Sign in with a Microsoft account before using Friends.");
  const { stored, session } = sessionForRequest({ sessionId });
  if (!stored) throw new Error("Friends need a Microsoft account. Sign in first.");
  return session;
}

async function persistSessions() {
  try {
    await saveAccounts(paths.accountsFile, sessions);
  } catch (error) {
    console.log(`[accounts] could not save sessions: ${error.message}`);
  }
}

// ---------------------------------------------------------------------------
// jobs + server-sent events
// ---------------------------------------------------------------------------

const jobs = new Map();
let jobSeq = 0;

function createJob(type) {
  const controller = new AbortController();
  const job = {
    id: `${type}-${Date.now().toString(36)}-${(jobSeq += 1)}`,
    type,
    status: "running",
    message: "",
    events: [],
    seq: 0,
    subscribers: new Set(),
    progress: null,
    signal: controller.signal,
    cancel: () => controller.abort(),
    startedAt: Date.now(),
  };
  jobs.set(job.id, job);
  return job;
}

function emit(job, payload) {
  job.seq += 1;
  const event = { ...payload, seq: job.seq, at: Date.now() };
  job.events.push(event);
  if (job.events.length > 1500) job.events.splice(0, job.events.length - 1500);
  for (const subscriber of job.subscribers) subscriber.send(event);
}

function log(job, line, level = "info") {
  emit(job, { type: "log", level, line });
}

function phase(job, name, message) {
  emit(job, { type: "phase", phase: name, message });
}

function finish(job, status, message) {
  if (job.status !== "running") return;
  job.status = status;
  job.message = message;
  emit(job, { type: "status", status, message });
  for (const subscriber of job.subscribers) subscriber.close();
  job.subscribers.clear();
  setTimeout(() => jobs.delete(job.id), 30 * 60_000).unref?.();
}

function jobStream(job) {
  const encoder = new TextEncoder();
  let subscriber = null;

  const stream = new ReadableStream({
    start(controller) {
      subscriber = {
        send(payload) {
          try {
            controller.enqueue(encoder.encode(`data: ${JSON.stringify(payload)}\n\n`));
          } catch {
            // The tab went away.
          }
        },
        close() {
          try {
            controller.close();
          } catch {
            // Already closed.
          }
        },
      };
      subscriber.send({ type: "hello", job: job.id, typeName: job.type, status: job.status });
      for (const event of job.events) subscriber.send(event);
      if (job.status === "running") job.subscribers.add(subscriber);
      else subscriber.close();
    },
    cancel() {
      if (subscriber) job.subscribers.delete(subscriber);
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-store",
      Connection: "keep-alive",
    },
  });
}

// ---------------------------------------------------------------------------
// Java runtime cache
// ---------------------------------------------------------------------------

let javaCache = null;
let javaAt = 0;

async function getJavas(force = false) {
  if (!force && javaCache && Date.now() - javaAt < 60_000) return javaCache;
  const [system, managed] = await Promise.all([detectJavas(), managedJavas(ROOT)]);
  const seen = new Set();
  javaCache = [...managed, ...system]
    .filter((runtime) => {
      if (seen.has(runtime.path)) return false;
      seen.add(runtime.path);
      return true;
    })
    .sort((a, b) => b.major - a.major);
  javaAt = Date.now();
  return javaCache;
}

// ---------------------------------------------------------------------------
// launch preparation (shared by /api/launch and /api/command)
// ---------------------------------------------------------------------------

function offlineUuidFor(value, name) {
  const clean = String(value ?? "").replace(/-/g, "").toLowerCase();
  if (/^[0-9a-f]{32}$/.test(clean)) {
    return `${clean.slice(0, 8)}-${clean.slice(8, 12)}-${clean.slice(12, 16)}-${clean.slice(16, 20)}-${clean.slice(20)}`;
  }
  // Java's offline UUID: MD5("OfflinePlayer:" + name), version 3. A short or
  // malformed UUID like "ad" makes Minecraft exit before the window opens.
  const bytes = createHash("md5").update(`OfflinePlayer:${name || "Player"}`).digest();
  bytes[6] = (bytes[6] & 0x0f) | 0x30;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = bytes.toString("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function sessionForRequest(request) {
  if (request.sessionId) {
    const stored = sessions.get(request.sessionId);
    if (!stored) throw new Error("That Microsoft session is no longer valid. Sign in again.");
    if (stored.expiresAt <= Date.now()) {
      sessions.delete(request.sessionId);
      persistSessions();
      throw new Error("That Microsoft session expired. Sign in again.");
    }
    return {
      stored,
      session: {
        username: stored.username,
        uuid: stored.uuid,
        accessToken: stored.accessToken,
        userType: "msa",
        xuid: stored.xuid ?? "0",
        clientId: MICROSOFT_CLIENT_ID,
      },
    };
  }

  return {
    stored: null,
    session: {
      username: request.offlineName || "Player",
      uuid: offlineUuidFor(request.offlineUuid, request.offlineName || "Player"),
      accessToken: "0",
      userType: "legacy",
      xuid: "0",
      clientId: MICROSOFT_CLIENT_ID,
    },
  };
}

/**
 * Stages the Wardrobe for this launch: a resource pack with the chosen body and,
 * on Fabric, the cosmetic mod plus the system properties naming the cape.
 * A missing asset is not fatal; the game launches with the default look.
 */
/** The pack format the running client expects, read from its own jar. */
async function resourcePackFormat(versionId) {
  try {
    const jar = path.join(paths.versions, versionId, `${versionId}.jar`);
    const text = readZipTextEntry(await fs.readFile(jar), "version.json");
    const data = text ? JSON.parse(text) : null;
    const value = data?.pack_version;
    const format = typeof value === "number" ? value : value?.resource_major ?? value?.resource;
    return Number.isInteger(format) && format > 0 ? format : 32;
  } catch {
    return 32;
  }
}

async function stageWardrobe(request, gameDir, versionId) {
  try {
    if (!request.cosmetics) {
      await clearWardrobe({ gameDir });
      return null;
    }
    return await applyWardrobe({
      gameDir,
      loader: request.loader === "fabric" ? "fabric" : "vanilla",
      selection: request.cosmetics,
      assetsDir: path.join(APP_DIR, "cosmetics", "assets"),
      modJar: path.join(APP_DIR, "cosmetics", "dist", MOD_FILE),
      cacheDir: path.join(ROOT, "cache", "skins"),
      packFormat: versionId ? await resourcePackFormat(versionId) : 32,
    });
  } catch (error) {
    console.warn(`[wardrobe] ${error?.message ?? error}`);
    return null;
  }
}

async function prepareLaunch(request, hooks = {}) {
  const plan = await planFor(request);
  const requiredMajor = plan.javaMajor ?? plan.version.javaVersion?.majorVersion ?? 21;

  let runtime;
  if (request.javaPath) {
    runtime = await probeJava(request.javaPath);
    if (!runtime) throw new Error(`No Java runtime could be started from ${request.javaPath}.`);
  } else {
    const runtimes = await getJavas();
    runtime = pickJava(runtimes, requiredMajor);
  }

  if ((!runtime || runtime.major < requiredMajor) && hooks.autoJava) {
    // Each Minecraft version gets exactly the runtime it declares. Java 25 for
    // 26.x lives beside Java 21 for 1.20.5 instead of replacing it.
    runtime = await installJava({
      root: ROOT,
      major: requiredMajor,
      log: hooks.log,
      onProgress: hooks.onProgress,
      signal: hooks.signal,
    });
    javaCache = null;
    await getJavas(true);
  }

  if (!runtime) {
    throw new Error(`This version needs Java ${requiredMajor}. OneClient can install it automatically when launching from the app.`);
  }
  if (runtime.major < requiredMajor) {
    throw new Error(
      `This version needs Java ${requiredMajor}, but the runtime selected is Java ${runtime.major}. ` +
        `Choose a Java ${requiredMajor} runtime or let OneClient install one for this version.`,
    );
  }

  const { stored, session } = sessionForRequest(request);
  const spawnPath = await spawnPathFor(runtime.path);
  const instanceId = safeInstanceId(request.instanceId);
  const gameDir = path.join(paths.instances, instanceId);
  await fs.mkdir(gameDir, { recursive: true });

  // A command preview has to show the same flags without writing files into an
  // instance the player did not ask to launch.
  const wardrobe =
    hooks.stage === false
      ? request.cosmetics
        ? { ...normalizeSelection(request.cosmetics), mod: request.loader === "fabric" ? "preview" : null }
        : null
      : await stageWardrobe(request, gameDir, plan.version.id);
  const settings = {
    ...(request.settings ?? {}),
    jvmArgs: [
      request.settings?.jvmArgs,
      ...(wardrobe
        ? cosmeticJvmArgs({
            player: session.username,
            skin: wardrobe.skin,
            cape: wardrobe.mod ? wardrobe.cape : "none",
          })
        : []),
    ]
      .filter((value) => typeof value === "string" && value.trim())
      .join(" "),
  };

  const build = buildLaunch({
    version: plan.version,
    platform: plan.platform,
    dirs: {
      gameDir,
      librariesDir: paths.libraries,
      assetsDir: paths.assets,
      nativesDir: path.join(paths.natives, plan.version.id),
      clientJar: path.join(paths.versions, plan.version.id, `${plan.version.id}.jar`),
      logConfig: plan.version.logging?.client?.file?.id
        ? path.join(paths.assets, "log_configs", plan.version.logging.client.file.id)
        : null,
    },
    session,
    settings,
    java: {
      path: spawnPath,
      major: runtime.major,
      arch: runtime.arch,
      totalRamMb: HOST_RAM_MB,
      cpuCores: HOST_CORES,
    },
    exists: (target) => {
      try {
        return fsSync.statSync(target).isFile();
      } catch {
        return false;
      }
    },
  });

  return { plan, runtime, spawnPath, stored, session, instanceId, gameDir, build };
}

/** The instance fields discovery needs, from a launch or install request. */
function instanceMetaFor(request, versionId) {
  return {
    versionId,
    loader: request.loader === "fabric" ? "fabric" : "vanilla",
    loaderVersion: request.loaderVersion,
    platformId: request.platformId,
    memoryMb: Number(request.settings?.memoryMb) || undefined,
    width: Number(request.settings?.width) || undefined,
    height: Number(request.settings?.height) || undefined,
    fullscreen: typeof request.settings?.fullscreen === "boolean" ? request.settings.fullscreen : undefined,
    jvmArgs: typeof request.settings?.jvmArgs === "string" ? request.settings.jvmArgs : undefined,
    gameArgs: typeof request.settings?.gameArgs === "string" ? request.settings.gameArgs : undefined,
    javaPath: typeof request.javaPath === "string" ? request.javaPath : undefined,
  };
}

async function nativeDirectories(build, versionId) {
  const dirs = new Set([path.join(paths.natives, versionId)]);
  for (const arg of build.args) {
    for (const prefix of [
      "-Djava.library.path=",
      "-Djna.tmpdir=",
      "-Dorg.lwjgl.system.SharedLibraryExtractPath=",
      "-Dio.netty.native.workdir=",
    ]) {
      if (!arg.startsWith(prefix)) continue;
      for (const dir of arg.slice(prefix.length).split(path.delimiter)) {
        if (dir) dirs.add(dir);
      }
    }
  }
  await Promise.all([...dirs].map((dir) => fs.mkdir(dir, { recursive: true }).catch(() => {})));
}

// ---------------------------------------------------------------------------
// install + launch
// ---------------------------------------------------------------------------

async function runInstall(job, request) {
  phase(job, "resolve", "Resolving version metadata");
  const plan = await planFor(request);
  log(
    job,
    `Plan: ${plan.counts.files} files, ${plan.counts.assets} asset objects, ${formatBytes(plan.totals.all)} total (${plan.counts.excludedLibraries} libraries filtered out for ${plan.platform.label}).`,
  );
  for (const warning of plan.warnings) log(job, warning, "warn");

  if (plan.assetIndex?.raw) {
    const indexFile = path.join(paths.assets, "indexes", `${plan.assetIndex.id}.json`);
    await fs.mkdir(path.dirname(indexFile), { recursive: true });
    await fs.writeFile(indexFile, JSON.stringify(plan.assetIndex.raw));
    log(job, `Wrote asset index ${plan.assetIndex.id}.json (${plan.assetIndex.count} objects)`);
  }

  phase(job, "download", "Downloading game files");
  const result = await ensureInstalled({
    root: ROOT,
    plan,
    signal: job.signal,
    log: (line, level) => log(job, line, level),
    onProgress: (progress) => {
      job.progress = progress;
      emit(job, { type: "progress", progress });
    },
  });

  if (result.natives > 0) log(job, `Unpacked ${result.natives} native library set(s)`);
  // Only a finished install makes the folder a version the client should list
  // in another browser profile.
  if (request.instanceId) {
    await saveInstanceMeta(
      path.join(paths.instances, safeInstanceId(request.instanceId)),
      instanceMetaFor(request, plan.version.id),
    ).catch(() => {});
  }
  finish(
    job,
    "done",
    `Installed ${result.downloaded} file(s) (${formatBytes(result.bytes)}), ${result.skipped} already present.`,
  );
}

async function runLaunch(job, request) {
  phase(job, "resolve", "Preparing the launch");
  const prepared = await prepareLaunch(request, {
    autoJava: true,
    signal: job.signal,
    log: (line) => log(job, line),
    onProgress: (progress) => {
      job.progress = { phase: "java", ...progress };
      emit(job, { type: "progress", progress: job.progress });
    },
  });

  await saveInstanceMeta(prepared.gameDir, {
    ...instanceMetaFor(request, prepared.plan.version.id),
    lastPlayed: Date.now(),
  }).catch(() => {});
  // The bridge already sees the offline identity and look at launch. Keeping a
  // copy lets a different browser profile arrive as the same player instead of
  // the default "Player" with a vanilla head.
  if (!prepared.stored && request.offlineName) {
    await saveClientProfile(ROOT, {
      name: request.offlineName,
      uuid: request.offlineUuid,
      ...(request.cosmetics ?? {}),
    }).catch(() => {});
  }

  phase(job, "check", "Checking installed files");
  const check = await checkPlan(prepared.plan, ROOT);
  if (check.missing > 0) {
    throw new Error(
      `${check.missing} file(s) are missing (${formatBytes(check.missingBytes)}). Install this instance first.`,
    );
  }
  if (prepared.build.missing.length > 0) {
    throw new Error(
      `${prepared.build.missing.length} classpath entr(ies) are missing, for example ${prepared.build.missing[0]}. Install again.`,
    );
  }

  log(job, `Using Java ${prepared.runtime.major} at ${prepared.runtime.path}`);
  if (prepared.build.droppedFlags.length > 0) {
    log(job, `Dropped JVM flags this Java cannot accept: ${prepared.build.droppedFlags.join(" ")}`, "warn");
  }

  await nativeDirectories(prepared.build, prepared.plan.version.id);
  log(job, `Launching ${prepared.plan.version.id} as ${prepared.session.username}${prepared.stored ? "" : " (offline)"}`);
  log(job, `Working directory: ${prepared.gameDir}`);
  log(job, redactArgs(prepared.build.args).map((arg) => (/\s/.test(arg) ? `"${arg}"` : arg)).join(" "));

  phase(job, "run", "Game is starting");
  const game = spawnGame({
    args: prepared.build.args,
    cwd: prepared.gameDir,
    onLine: (line, level) => log(job, line, level),
    onExit: (code) => {
      log(job, `Process exited with code ${code}`, code === 0 ? "info" : "warn");
    },
  });

  job.cancel = () => {
    log(job, "Stopping the game…", "warn");
    game.kill();
  };

  const code = await game.done;
  finish(
    job,
    code === 0 ? "done" : "error",
    code === 0
      ? "Game exited"
      : `Game exited with code ${code}. Logs: ${path.join(prepared.gameDir, "logs", "latest.log")}`,
  );
}

// ---------------------------------------------------------------------------
// mods (Java Edition instance folder)
// ---------------------------------------------------------------------------

function modsDir(instanceId) {
  return path.join(paths.instances, safeInstanceId(instanceId), "mods");
}

/**
 * A jar's fabric.mod.json holds the name and version the mod itself reports.
 * Reading it turns `sodium-fabric-0.9.2+mc26.1.2.jar` into "Sodium", which is
 * what a mod menu should show. The entry is cached by file stamp so a poll does
 * not reopen every jar.
 */
const MOD_META_CACHE = new Map();
const MOD_META_LIMIT = 300;

async function modMeta(file, name, stat) {
  const key = `${name}:${stat.mtimeMs}:${stat.size}`;
  const cached = MOD_META_CACHE.get(key);
  if (cached) return cached;

  let meta = null;
  try {
    const text = readZipTextEntry(await fs.readFile(file), "fabric.mod.json");
    if (text) {
      const data = JSON.parse(text);
      meta = {
        id: typeof data.id === "string" ? data.id.slice(0, 64) : "",
        title: typeof data.name === "string" && data.name.trim() ? data.name.trim().slice(0, 80) : "",
        version: typeof data.version === "string" ? data.version.slice(0, 40) : "",
        description: typeof data.description === "string" ? data.description.trim().slice(0, 220) : "",
      };
    }
  } catch {
    // A damaged jar still belongs in the list; it just has no metadata.
    meta = null;
  }

  if (!meta) {
    const base = name.replace(/\.jar(\.disabled)?$/i, "");
    meta = { id: "", title: base, version: "", description: "" };
  }

  MOD_META_CACHE.set(key, meta);
  if (MOD_META_CACHE.size > MOD_META_LIMIT) {
    MOD_META_CACHE.delete(MOD_META_CACHE.keys().next().value);
  }
  return meta;
}

async function listMods(instanceId) {
  const dir = modsDir(instanceId);
  let names;
  try {
    names = await fs.readdir(dir);
  } catch {
    return [];
  }
  const files = [];
  for (const name of names) {
    if (!/\.jar(\.disabled)?$/i.test(name)) continue;
    const file = path.join(dir, name);
    const stat = await fs.stat(file).catch(() => null);
    if (!stat?.isFile()) continue;
    files.push({
      name,
      bytes: stat.size,
      disabled: name.endsWith(".disabled"),
      at: stat.mtimeMs,
      ...(await modMeta(file, name, stat)),
    });
  }
  return files.sort((a, b) => (a.title || a.name).localeCompare(b.title || b.name));
}

/** Renaming a jar to .disabled keeps it on disk while Fabric stops loading it. */
async function toggleMod(instanceId, rawName) {
  const dir = modsDir(instanceId);
  const name = path.basename(String(rawName ?? "").replaceAll("\\", "/"));
  if (!/\.jar(\.disabled)?$/i.test(name) || name.startsWith(".")) {
    throw new Error("Only mod jars can be toggled.");
  }
  const disabled = name.endsWith(".disabled");
  const base = disabled ? name.slice(0, -9) : name;
  const target = disabled ? base : `${base}.disabled`;
  try {
    await fs.rename(path.join(dir, name), path.join(dir, target));
  } catch (error) {
    if (error?.code === "ENOENT") throw new Error("That mod changed on disk — retry to reload the list.");
    if (error?.code === "EBUSY" || error?.code === "EPERM") {
      throw new Error("Close Minecraft first — Windows locks the mod file while the game runs.");
    }
    throw error;
  }
  return listMods(instanceId);
}

/**
 * The mods OneClient ships as its own pack. Slugs let the pack notice a mod the
 * player installed from Browse and leave it alone instead of writing a second
 * copy of the same jar.
 */
const MOD_PACK = [
  { id: "P7dR8mSH", slug: "fabric-api" },
  { id: "AANobbMI", slug: "sodium" },
  { id: "YL57xq9U", slug: "iris" },
  { id: "mOgUt4GM", slug: "modmenu" },
  { id: "gvQqBUqZ", slug: "lithium" },
  { id: "uXXizFIs", slug: "ferrite-core" },
  { id: "NNAgCjsB", slug: "entityculling" },
];

const normalizeSlug = (value) => String(value).toLowerCase().replace(/[^a-z0-9]/g, "");

async function installModPack(instanceId, gameVersion) {
  const dir = modsDir(instanceId);
  await fs.mkdir(dir, { recursive: true });
  const existing = (await listMods(instanceId)).map((mod) => normalizeSlug(mod.name));
  const installed = [];
  const skipped = [];
  const failed = [];

  for (const entry of MOD_PACK) {
    if (existing.some((name) => name.includes(normalizeSlug(entry.slug)))) {
      skipped.push(entry.slug);
      continue;
    }
    try {
      const version = await compatibleModVersion(entry.id, gameVersion);
      if (!version) {
        failed.push(`${entry.slug}: no build for ${gameVersion}`);
        continue;
      }
      const result = await installModFile(version, dir);
      installed.push(result.title || result.name);
      existing.push(normalizeSlug(result.name));
    } catch (error) {
      failed.push(`${entry.slug}: ${error?.message ?? error}`);
    }
  }

  return { installed, skipped, failed, mods: await listMods(instanceId) };
}

// Modrinth installs are resolved and downloaded here, not in the page: the
// bridge already owns file writes, and this keeps the download URL and hash out
// of browser JavaScript.
const MODRINTH_API = "https://api.modrinth.com/v2";
const MODRINTH_HEADERS = { "User-Agent": `OneClient/${VERSION} (local browser launcher)` };

async function modrinth(pathname) {
  const response = await fetch(`${MODRINTH_API}${pathname}`, { headers: MODRINTH_HEADERS });
  if (!response.ok) {
    if (response.status === 404) throw new Error("Modrinth could not find that project.");
    throw new Error(`Modrinth returned ${response.status}.`);
  }
  return response.json();
}

async function compatibleModVersion(projectId, gameVersion) {
  const params = new URLSearchParams({
    game_versions: JSON.stringify([gameVersion]),
    loaders: JSON.stringify(["fabric"]),
  });
  const versions = await modrinth(`/project/${encodeURIComponent(projectId)}/version?${params}`);
  if (!Array.isArray(versions) || versions.length === 0) return null;
  return versions.find((version) => version?.version_type === "release") ?? versions[0];
}

async function installModFile(version, dir) {
  const files = Array.isArray(version?.files) ? version.files : [];
  const file = files.find((entry) => entry?.primary) ?? files[0];
  if (!file?.url || typeof file.filename !== "string") throw new Error("That build has no downloadable .jar.");
  const name = safeModName(file.filename);

  const response = await fetch(file.url, { headers: MODRINTH_HEADERS });
  if (!response.ok) throw new Error(`The mod download returned ${response.status}.`);
  const data = new Uint8Array(await response.arrayBuffer());
  if (data.byteLength > 250 * 1024 * 1024) throw new Error("That mod file is too large.");
  if (file.hashes?.sha1) {
    const actual = createHash("sha1").update(data).digest("hex");
    if (actual !== file.hashes.sha1) throw new Error("The mod file failed its SHA-1 check.");
  }

  const target = path.join(dir, name);
  const temporary = `${target}.part`;
  await fs.writeFile(temporary, data);
  await fs.rm(target, { force: true });
  await fs.rename(temporary, target);

  return {
    name,
    title: String(version.name ?? name),
    versionNumber: String(version.version_number ?? ""),
    projectId: String(version.project_id ?? ""),
  };
}

// ---------------------------------------------------------------------------
// static files
// ---------------------------------------------------------------------------

function inside(base, target) {
  const relative = path.relative(base, target);
  return relative === "" || (!relative.startsWith("..") && !path.isAbsolute(relative));
}

async function serveDist(pathname) {
  let decoded;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return new Response("Bad request", { status: 400 });
  }

  const relative = decoded === "/" ? "index.html" : decoded.replace(/^\/+/, "");
  const target = path.normalize(path.join(DIST_DIR, relative));
  if (!inside(DIST_DIR, target)) return new Response("Forbidden", { status: 403 });

  try {
    const data = await fs.readFile(target);
    return new Response(data, {
      headers: {
        "Content-Type": contentType(target),
        "Cache-Control": "no-store",
      },
    });
  } catch {
    if (!path.extname(target)) {
      try {
        const index = await fs.readFile(path.join(DIST_DIR, "index.html"));
        return new Response(index, { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } });
      } catch {
        // Fall through.
      }
    }
    return new Response("Not found. Run `bun run build` first.", { status: 404 });
  }
}

// ---------------------------------------------------------------------------
// routing
// ---------------------------------------------------------------------------

async function api(req, url) {
  const method = req.method;
  const route = url.pathname;

  if (route === "/api/health" && method === "GET") {
    const javas = await getJavas();
    const engine = await webEngine.status().catch(() => ({ installed: false }));
    return json({
      ok: true,
      name: "OneClient",
      version: VERSION,
      host: { platform: process.platform, arch: process.arch, ramMb: HOST_RAM_MB, cores: HOST_CORES },
      home: ROOT,
      java: javas,
      accounts: listSessions(),
      engineOrigin,
      engine: { installed: engine.installed, files: engine.files, bytes: engine.bytes, entry: engine.entry ?? null },
      platforms: Object.values(PLATFORMS).map((platform) => ({ id: platform.id, label: platform.label })),
    });
  }

  if (route === "/api/accounts" && method === "GET") {
    return json({ accounts: listSessions() });
  }

  if (route === "/api/manifest" && method === "GET") {
    return json(await getManifest());
  }

  if (route === "/api/version-arts" && method === "GET") {
    return json(await getVersionArts());
  }

  if (route === "/api/version" && method === "GET") {
    const id = url.searchParams.get("id");
    if (!id) return json({ error: "id is required" }, 400);
    return json(await getRawVersion(id));
  }

  if (route === "/api/fabric" && method === "GET") {
    const mc = url.searchParams.get("mc");
    if (!mc) return json({ error: "mc is required" }, 400);
    const response = await metadataFetch(`https://meta.fabricmc.net/v2/versions/loader/${encodeURIComponent(mc)}`);
    return json(await response.json());
  }

  if (route === "/api/plan" && method === "POST") {
    const request = await body(req);
    const plan = await planFor(request);
    const check = await checkPlan(plan, ROOT);
    return json({ plan: planSummary(plan), check });
  }

  if (route === "/api/check" && method === "POST") {
    const request = await body(req);
    const plan = await planFor(request);
    return json(await checkPlan(plan, ROOT));
  }

  if (route === "/api/command" && method === "POST") {
    const request = await body(req);
    // Previewing a command must not fail on a Java version Play would simply
    // install. The download only happens when the runtime is actually missing.
    const prepared = await prepareLaunch(request, { autoJava: true, stage: false });
    return json({
      commandLine: prepared.build.commandLine,
      args: redactArgs(prepared.build.args),
      java: { path: prepared.runtime.path, major: prepared.runtime.major, arch: prepared.runtime.arch },
      missing: prepared.build.missing,
      droppedFlags: prepared.build.droppedFlags,
      gameDir: prepared.gameDir,
      account: { username: prepared.session.username, kind: prepared.stored ? "microsoft" : "offline" },
    });
  }

  if (route === "/api/install" && method === "POST") {
    const request = await body(req);
    const key = [
      safeInstanceId(request.instanceId),
      request.versionId,
      request.loader,
      request.loaderVersion,
      request.platformId,
    ].join("|");
    const running = [...jobs.values()].find((job) => job.type === "install" && job.status === "running" && job.key === key);
    if (running) return json({ jobId: running.id, reused: true });
    const job = createJob("install");
    job.key = key;
    runInstall(job, request).catch((error) =>
      finish(job, job.cancelled ? "cancelled" : "error", job.cancelled ? "Install cancelled" : (error?.message ?? String(error))),
    );
    return json({ jobId: job.id });
  }

  if (route === "/api/launch" && method === "POST") {
    const request = await body(req);
    const job = createJob("launch");
    runLaunch(job, request).catch((error) =>
      finish(job, job.cancelled ? "cancelled" : "error", job.cancelled ? "Launch cancelled" : (error?.message ?? String(error))),
    );
    return json({ jobId: job.id });
  }

  const jobMatch = /^\/api\/jobs\/([^/]+)(\/events|\/stop)?$/.exec(route);
  if (jobMatch) {
    const job = jobs.get(jobMatch[1]);
    if (!job) return json({ error: "unknown job" }, 404);
    if (jobMatch[2] === "/events" && method === "GET") return jobStream(job);
    if (jobMatch[2] === "/stop" && method === "POST") {
      job.cancelled = true;
      job.cancel?.();
      log(job, "Stop requested", "warn");
      return json({ ok: true });
    }
    return json({ id: job.id, status: job.status, message: job.message, progress: job.progress });
  }

  if (route === "/api/auth/device" && method === "POST") {
    const device = await requestDeviceCode();
    const flow = crypto.randomUUID();
    pendingFlows.set(flow, { deviceCode: device.deviceCode, at: Date.now() });
    return json({
      flow,
      userCode: device.userCode,
      verificationUri: device.verificationUri,
      expiresIn: device.expiresIn,
      interval: device.interval,
      message: device.message,
    });
  }

  if (route === "/api/auth/poll" && method === "POST") {
    const { flow } = await body(req);
    const pending = pendingFlows.get(flow);
    if (!pending) return json({ error: "This sign-in attempt expired. Start again." }, 400);
    if (Date.now() - pending.at > 20 * 60_000) {
      pendingFlows.delete(flow);
      return json({ error: "This sign-in attempt expired. Start again." }, 400);
    }

    const result = await pollDeviceCode(pending.deviceCode);
    if (result.pending) return json({ pending: true });
    if (result.error) {
      pendingFlows.delete(flow);
      return json({ error: result.error }, 400);
    }

    const { session } = await completeLogin(result.msaToken);
    const id = crypto.randomUUID();
    sessions.set(id, session);
    pendingFlows.delete(flow);
    await persistSessions();
    return json({ session: publicSession(id, session) });
  }

  if (route === "/api/auth/session" && method === "GET") {
    const id = url.searchParams.get("id");
    const session = sessions.get(id);
    if (!session || session.expiresAt <= Date.now()) return json({ error: "not signed in" }, 404);
    return json({ session: publicSession(id, session) });
  }

  if (route === "/api/auth/signout" && method === "POST") {
    const { sessionId } = await body(req);
    sessions.delete(sessionId);
    plusClients.delete(sessionId);
    await persistSessions();
    return json({ ok: true });
  }

  if (route === "/api/plus/status" && method === "GET") {
    const sessionId = url.searchParams.get("sessionId");
    const stored = sessionId ? sessions.get(sessionId) : null;
    if (!sessionId || !stored || stored.expiresAt <= Date.now()) return json({ connected: false });
    return json(plusClients.get(sessionId)?.status() ?? { connected: false });
  }

  if (route === "/api/plus/connect" && method === "POST") {
    const { sessionId, consent } = await body(req);
    if (!consent) {
      return json({ error: "Accept the OneClient terms and privacy policy before connecting Friends." }, 400);
    }
    const id = String(sessionId ?? "");
    return json(await plusClient(id).connect(plusAccount(id)));
  }

  if (route === "/api/plus/disconnect" && method === "POST") {
    const { sessionId } = await body(req);
    if (sessionId) plusClients.delete(String(sessionId));
    return json({ connected: false });
  }

  if (route === "/api/plus/friends" && method === "GET") {
    const sessionId = url.searchParams.get("sessionId") ?? "";
    return json({ friends: await plusClient(sessionId).friends(plusAccount(sessionId)) });
  }

  if (route === "/api/plus/requests" && method === "GET") {
    const sessionId = url.searchParams.get("sessionId") ?? "";
    return json(await plusClient(sessionId).requests(plusAccount(sessionId)));
  }

  if (route === "/api/plus/requests" && method === "POST") {
    const { sessionId, username } = await body(req);
    const clean = String(username ?? "").trim();
    if (!/^[A-Za-z0-9_]{1,16}$/.test(clean)) {
      return json({ error: "Enter a Minecraft name with 1 to 16 letters, numbers or underscores." }, 400);
    }
    const id = String(sessionId ?? "");
    const request = await plusClient(id).sendRequest(plusAccount(id), clean);
    return json({ request });
  }

  if (route === "/api/plus/requests/respond" && method === "POST") {
    const { sessionId, requestId, action } = await body(req);
    const id = Number(requestId);
    if (!Number.isInteger(id) || id <= 0) return json({ error: "Unknown friend request." }, 400);
    if (action !== "accept" && action !== "decline") return json({ error: "Unknown friend request action." }, 400);
    const socialId = String(sessionId ?? "");
    await plusClient(socialId).respond(plusAccount(socialId), id, action);
    return json({ ok: true });
  }

  if (route === "/api/web/engine" && method === "GET") {
    return json({ ...(await webEngine.status()), origin: engineOrigin });
  }

  if (route === "/api/web/engine" && method === "POST") {
    const form = await req.formData();
    const file = form.get("file");
    const result = await webEngine.install(file);
    return json({ ...result, origin: engineOrigin });
  }

  if (route === "/api/web/engine" && method === "DELETE") {
    return json({ ...(await webEngine.remove()), origin: engineOrigin });
  }

  if (route === "/api/instances" && method === "GET") {
    return json({ instances: await discoverInstances(paths.instances, hostPlatformId()) });
  }

  if (route === "/api/client-profile" && method === "GET") {
    return json({ profile: await readClientProfile(ROOT) });
  }

  const modInstallMatch = /^\/api\/instances\/([^/]+)\/mods\/install$/.exec(route);
  if (modInstallMatch) {
    if (method !== "POST") return json({ error: "Method not allowed" }, 405);
    const instanceId = safeInstanceId(modInstallMatch[1]);
    const payload = await body(req);
    const projectId = String(payload.projectId ?? "");
    const gameVersion = minecraftGameVersion(payload.gameVersion);
    if (!/^[A-Za-z0-9_-]{1,64}$/.test(projectId)) return json({ error: "Invalid Modrinth project." }, 400);
    if (!/^[A-Za-z0-9._-]{1,32}$/.test(gameVersion)) return json({ error: "Invalid Minecraft version." }, 400);
    if (payload.loader !== "fabric") {
      return json({ error: "Mods need a Fabric instance. Create one in Versions first." }, 400);
    }

    const version = await compatibleModVersion(projectId, gameVersion);
    if (!version) {
      return json({ error: `No Fabric build of this mod supports Minecraft ${gameVersion}.` }, 404);
    }

    const dir = modsDir(instanceId);
    await fs.mkdir(dir, { recursive: true });
    const main = await installModFile(version, dir);
    const installed = [main];
    const warnings = [];
    const dependencies = Array.isArray(version.dependencies)
      ? version.dependencies.filter((dependency) => dependency?.dependency_type === "required").slice(0, 8)
      : [];
    const seen = new Set([projectId]);

    for (const dependency of dependencies) {
      const dependencyProject = String(dependency?.project_id ?? "");
      if (!dependencyProject || seen.has(dependencyProject)) continue;
      seen.add(dependencyProject);
      try {
        const dependencyVersion = dependency.version_id
          ? await modrinth(`/version/${encodeURIComponent(String(dependency.version_id))}`)
          : await compatibleModVersion(dependencyProject, gameVersion);
        if (!dependencyVersion) {
          warnings.push(`No Fabric build of a required dependency for ${gameVersion}.`);
          continue;
        }
        installed.push(await installModFile(dependencyVersion, dir));
      } catch (error) {
        warnings.push(`A required dependency could not be installed: ${error?.message ?? error}`);
      }
    }

    return json({
      mods: await listMods(instanceId),
      installed: { ...main, dependencies: installed.slice(1) },
      warnings,
    });
  }

  const modToggleMatch = /^\/api\/instances\/([^/]+)\/mods\/toggle$/.exec(route);
  if (modToggleMatch) {
    if (method !== "POST") return json({ error: "Method not allowed" }, 405);
    const instanceId = safeInstanceId(modToggleMatch[1]);
    try {
      const payload = await body(req);
      return json({ mods: await toggleMod(instanceId, payload.name) });
    } catch (error) {
      // Windows keeps a jar open while the JVM has it on its classpath, so a
      // rename fails with EBUSY. Say what to do instead of leaking the errno.
      const busy = error?.code === "EBUSY" || error?.code === "EPERM" || error?.code === "EACCES";
      return json(
        {
          error: busy
            ? "Close Minecraft before enabling or disabling this mod; the running game holds the jar open."
            : error?.message ?? "Could not toggle that mod.",
        },
        400,
      );
    }
  }

  const modPackMatch = /^\/api\/instances\/([^/]+)\/mods\/pack$/.exec(route);
  if (modPackMatch) {
    if (method !== "POST") return json({ error: "Method not allowed" }, 405);
    const instanceId = safeInstanceId(modPackMatch[1]);
    const payload = await body(req);
    const gameVersion = minecraftGameVersion(payload.gameVersion);
    if (!/^[A-Za-z0-9._-]{1,32}$/.test(gameVersion)) return json({ error: "Invalid Minecraft version." }, 400);
    if (payload.loader !== "fabric") {
      return json({ error: "The OneClient pack needs a Fabric instance." }, 400);
    }
    return json(await installModPack(instanceId, gameVersion));
  }

  const modsMatch = /^\/api\/instances\/([^/]+)\/mods$/.exec(route);
  if (modsMatch) {
    const instanceId = safeInstanceId(modsMatch[1]);
    if (method === "GET") return json({ mods: await listMods(instanceId) });
    if (method === "POST") {
      const form = await req.formData();
      const file = form.get("file");
      if (!file || typeof file.arrayBuffer !== "function") return json({ error: "Choose a .jar file" }, 400);
      const name = safeModName(file.name);
      const dir = modsDir(instanceId);
      await fs.mkdir(dir, { recursive: true });
      await fs.writeFile(path.join(dir, name), new Uint8Array(await file.arrayBuffer()));
      return json({ mods: await listMods(instanceId) });
    }
    if (method === "DELETE") {
      const name = safeModName(url.searchParams.get("name"));
      await fs.rm(path.join(modsDir(instanceId), name), { force: true });
      return json({ mods: await listMods(instanceId) });
    }
  }

  return json({ error: `no route for ${method} ${route}` }, 404);
}

const pendingFlows = new Map();

// The Web Edition iframe is served from a second loopback origin. A downloaded
// browser build is third-party code; same-origin would let it call /api/launch.
let engineServer = null;
let engineOrigin = null;

async function startEngineServer() {
  const base = Number(process.env.ENGINE_PORT) || PORT + 2;
  let lastError = null;
  for (let attempt = 0; attempt < 6; attempt += 1) {
    const port = base + attempt;
    try {
      const server = Bun.serve({
        hostname: HOST,
        port,
        fetch(request) {
          const url = new URL(request.url);
          return webEngine.serve(`/game${url.pathname}`);
        },
      });
      engineServer = server;
      engineOrigin = `http://${HOST}:${server.port}`;
      return;
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError ?? new Error("Could not start the Web Edition server");
}

await startEngineServer().catch((error) => {
  console.log(`[engine] Web Edition server unavailable: ${error.message}`);
});

const server = Bun.serve({
  hostname: HOST,
  port: PORT,
  maxRequestBodySize: 512 * 1024 * 1024,
  async fetch(req) {
    const url = new URL(req.url);

    if (url.pathname === "/game" || url.pathname.startsWith("/game/")) {
      // Deliberately not served from the launcher origin: an imported build is
      // third-party code and must not be able to call /api/launch. The client
      // loads it from the isolated engine origin instead.
      return new Response("Web Edition is served from its isolated origin.", { status: 404 });
    }

    if (url.pathname.startsWith("/api/")) {
      // Same-origin only. Without this a page served anywhere could POST to the
      // loopback bridge and start installs or launches (CSRF on localhost).
      const origin = req.headers.get("origin");
      if (origin) {
        let originHost = null;
        try {
          originHost = new URL(origin).host;
        } catch {
          return json({ error: "bad origin" }, 403);
        }
        if (originHost !== req.headers.get("host")) return json({ error: "cross-origin request refused" }, 403);
      }
      if (req.headers.get("sec-fetch-site") === "cross-site") {
        return json({ error: "cross-origin request refused" }, 403);
      }

      try {
        return await api(req, url);
      } catch (error) {
        return json({ error: error?.message ?? String(error) }, 400);
      }
    }
    return serveDist(url.pathname);
  },
});

setInterval(() => {
  const cutoff = Date.now() - 60 * 60_000;
  for (const [id, job] of jobs) {
    if (job.status !== "running" && job.startedAt < cutoff) jobs.delete(id);
  }
}, 10 * 60_000).unref?.();

const clientBuilt = fsSync.existsSync(path.join(DIST_DIR, "index.html"));

console.log(`\n  OneClient bridge v${VERSION}`);
console.log(`  Launcher   http://${HOST}:${server.port}`);
console.log(`  Client     ${clientBuilt ? "built" : "not built — run `bun run build`"}`);
console.log(`  Web engine ${engineOrigin ?? "(unavailable)"}`);
console.log(`  Game files ${ROOT}`);
console.log(`  Java       ${(javaCache ?? []).length ? "cached" : "on first request"}`);
console.log(`  Accounts   ${listSessions().length} saved Microsoft session(s)\n`);

if (OPEN_CLIENT) {
  if (clientBuilt) {
    openClient(browserUrl(HOST, server.port));
  } else {
    // Opening a tab that only says "run bun run build" is worse than saying it here.
    console.log("  Browser    skipped, the client is not built. Run `bun run open` instead.\n");
  }
}
