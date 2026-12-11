/**
 * Per-version Java runtimes.
 *
 * Minecraft 26.x is compiled for Java 25 while 1.20.5 runs on Java 21. Instead
 * of making the user install each JDK globally, the bridge downloads the exact
 * Eclipse Temurin JRE into its own folder and uses it only for the version that
 * asked for it.
 */
import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { extractZip } from "./zip.js";
import { probeJava } from "./java.js";

const JAVA_BIN = process.platform === "win32" ? "java.exe" : "java";

function platformName() {
  if (process.platform === "win32") return "windows";
  if (process.platform === "darwin") return "mac";
  return "linux";
}

function architectureName() {
  if (process.arch === "arm64") return "aarch64";
  if (process.arch === "ia32") return "x86";
  return "x64";
}

async function exists(target) {
  try {
    await fs.access(target);
    return true;
  } catch {
    return false;
  }
}

async function findJava(home, depth = 0) {
  if (depth > 4) return null;
  const direct = path.join(home, "bin", JAVA_BIN);
  if (await exists(direct)) return direct;
  let entries;
  try {
    entries = await fs.readdir(home, { withFileTypes: true });
  } catch {
    return null;
  }
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const found = await findJava(path.join(home, entry.name), depth + 1);
    if (found) return found;
  }
  return null;
}

export async function managedJavas(root) {
  const base = path.join(root, "java");
  let entries;
  try {
    entries = await fs.readdir(base, { withFileTypes: true });
  } catch {
    return [];
  }
  const found = [];
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const binary = await findJava(path.join(base, entry.name));
    if (!binary) continue;
    const info = await probeJava(binary);
    if (info) found.push({ ...info, managed: true, home: path.dirname(path.dirname(binary)) });
  }
  return found;
}

async function download(url, destination, { onProgress, signal } = {}) {
  const response = await fetch(url, { signal });
  if (!response.ok) throw new Error(`The Java download returned ${response.status}.`);
  const total = Number(response.headers.get("content-length") ?? 0) || 0;
  const handle = await fs.open(destination, "w");
  try {
    if (!response.body) {
      const data = new Uint8Array(await response.arrayBuffer());
      await handle.write(data);
      onProgress?.({ received: data.byteLength, total: data.byteLength || total });
      return;
    }
    const reader = response.body.getReader();
    let received = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      received += value.byteLength;
      await handle.write(value);
      onProgress?.({ received, total });
    }
  } finally {
    await handle.close();
  }
}

async function extract(archive, destination) {
  const data = new Uint8Array(await fs.readFile(archive));
  if (archive.toLowerCase().endsWith(".zip")) {
    await extractZip(data, destination, "");
    return;
  }
  // Adoptium ships .tar.gz for Linux and macOS. Windows has bsdtar too, so a
  // single system call covers all three platforms without another dependency.
  const proc = Bun.spawn(["tar", "-xzf", archive, "-C", destination], { stdout: "pipe", stderr: "pipe" });
  const error = await new Response(proc.stderr).text();
  const code = await proc.exited;
  if (code !== 0) throw new Error(`Could not extract the Java runtime: ${error.trim() || `tar exited ${code}`}`);
}

/**
 * Download and install a Temurin JRE for one Java major, or reuse the copy that
 * a previous launch already installed.
 */
export async function installJava({ root, major, onProgress, log, signal }) {
  const target = path.join(root, "java", `temurin-${major}`);
  const existing = await findJava(target);
  if (existing) {
    const info = await probeJava(existing);
    if (info && info.major >= major) {
      log?.(`Using OneClient's Java ${info.major} runtime for this version.`);
      return { ...info, managed: true, home: path.dirname(path.dirname(existing)) };
    }
  }

  const os = platformName();
  const arch = architectureName();
  const query = new URLSearchParams({
    architecture: arch,
    image_type: "jre",
    os,
    vendor: "eclipse",
  });
  log?.(`Java ${major} is required. Finding Eclipse Temurin ${major} for ${os}-${arch}…`);
  const response = await fetch(`https://api.adoptium.net/v3/assets/latest/${major}/hotspot?${query}`, { signal });
  if (!response.ok) throw new Error(`Adoptium returned ${response.status} while looking for Java ${major}.`);
  const assets = await response.json();
  const asset = Array.isArray(assets) ? assets[0] : null;
  const pkg = asset?.binary?.package ?? asset?.binary?.installer;
  if (!pkg?.link || !pkg?.name) {
    throw new Error(`No downloadable Java ${major} runtime was found for ${os}-${arch}.`);
  }

  const cacheDir = path.join(root, "java", "downloads");
  await fs.mkdir(cacheDir, { recursive: true });
  const archive = path.join(cacheDir, path.basename(pkg.name));
  const size = Number(pkg.size ?? 0);
  log?.(`Downloading Java ${major} (${size ? `${(size / 1024 / 1024).toFixed(1)} MB` : "runtime"})…`);
  await download(pkg.link, archive, { onProgress, signal });

  if (pkg.checksum) {
    const data = new Uint8Array(await fs.readFile(archive));
    const hash = createHash("sha256").update(data).digest("hex");
    if (hash !== String(pkg.checksum).toLowerCase()) {
      await fs.rm(archive, { force: true });
      throw new Error("The Java runtime failed its SHA-256 check.");
    }
  }

  await fs.rm(target, { recursive: true, force: true });
  await fs.mkdir(target, { recursive: true });
  log?.(`Installing Java ${major} into OneClient's runtimes folder…`);
  await extract(archive, target);
  await fs.rm(archive, { force: true });

  const binary = await findJava(target);
  if (!binary) throw new Error(`Java ${major} was downloaded but its java executable was not found.`);
  const info = await probeJava(binary);
  if (!info || info.major < major) {
    throw new Error(`Java ${major} was installed but did not report the expected version.`);
  }
  log?.(`Java ${info.major} is ready. This version will use it from now on.`);
  return { ...info, managed: true, home: path.dirname(path.dirname(binary)) };
}
