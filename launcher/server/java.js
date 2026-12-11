/**
 * Java discovery for the bridge. A browser cannot ask the operating system what
 * runtimes exist, so the bridge probes PATH, JAVA_HOME and the usual install
 * directories and reports each runtime's major version and bitness.
 */
import fs from "node:fs/promises";
import path from "node:path";
import os from "node:os";

const JAVA_BIN = process.platform === "win32" ? "java.exe" : "java";

function commonRoots() {
  if (process.platform === "win32") {
    const bases = [process.env.ProgramFiles, process.env["ProgramFiles(x86)"], process.env.LOCALAPPDATA].filter(Boolean);
    const vendors = [
      "Eclipse Adoptium",
      "Eclipse Foundation",
      "Microsoft",
      "Java",
      "Zulu",
      "Amazon Corretto",
      "BellSoft",
      "Semeru",
    ];
    const roots = [];
    for (const base of bases) for (const vendor of vendors) roots.push(path.join(base, vendor));
    return roots;
  }
  if (process.platform === "darwin") {
    return ["/Library/Java/JavaVirtualMachines", path.join(os.homedir(), "Library/Java/JavaVirtualMachines")];
  }
  return ["/usr/lib/jvm", "/usr/java", "/opt/java"];
}

async function exists(target) {
  try {
    await fs.access(target);
    return true;
  } catch {
    return false;
  }
}

function binaryIn(home) {
  return process.platform === "darwin" ? path.join(home, "Contents", "Home", "bin", JAVA_BIN) : path.join(home, "bin", JAVA_BIN);
}

async function siblings(root) {
  try {
    const entries = await fs.readdir(root, { withFileTypes: true });
    return entries.filter((entry) => entry.isDirectory() || entry.isSymbolicLink()).map((entry) => path.join(root, entry.name));
  } catch {
    return [];
  }
}

function parseVersion(output) {
  const match = /(?:java|openjdk) version "(\d+)(?:\.(\d+))?/i.exec(output);
  if (!match) return null;
  const first = Number.parseInt(match[1], 10);
  const second = match[2] ? Number.parseInt(match[2], 10) : 0;
  const major = first === 1 && second > 0 ? second : first;
  const arch = /64-Bit/i.test(output) ? "amd64" : /32-Bit/i.test(output) ? "x86" : process.arch === "arm64" ? "aarch64" : "amd64";
  const raw = output.split(/\r?\n/).find((line) => line.trim())?.trim() ?? "";
  return { major, arch, raw };
}

export async function probeJava(javaPath) {
  try {
    const proc = Bun.spawn([javaPath, "-version"], { stdout: "pipe", stderr: "pipe" });
    const [stdout, stderr] = await Promise.all([
      new Response(proc.stdout).text(),
      new Response(proc.stderr).text(),
    ]);
    await proc.exited;
    const output = `${stdout}\n${stderr}`;
    const parsed = parseVersion(output);
    if (!parsed) return null;
    return { path: javaPath, ...parsed };
  } catch {
    return null;
  }
}

export async function detectJavas() {
  const candidates = new Set();

  if (process.env.JAVA_HOME) candidates.add(binaryIn(process.env.JAVA_HOME));
  // Resolve the PATH entry so the same runtime is not reported twice (once as
  // bare "java", once as the absolute vendor path).
  candidates.add(Bun.which(JAVA_BIN) ?? JAVA_BIN);

  for (const root of commonRoots()) {
    if (!(await exists(root))) continue;
    // One level down for Windows/Linux vendor folders, two for macOS bundles.
    for (const child of await siblings(root)) {
      candidates.add(binaryIn(child));
      if (process.platform === "darwin") {
        for (const nested of await siblings(path.join(child, "Contents", "Home"))) {
          candidates.add(path.join(nested, "bin", JAVA_BIN));
        }
      }
    }
  }

  const found = [];
  const seen = new Set();
  for (const candidate of candidates) {
    const resolved = candidate === JAVA_BIN ? candidate : path.resolve(candidate);
    if (seen.has(resolved)) continue;
    seen.add(resolved);
    if (candidate !== JAVA_BIN && !(await exists(candidate))) continue;
    const info = await probeJava(candidate);
    if (info) found.push(info);
  }

  found.sort((a, b) => b.major - a.major);
  return found;
}

/**
 * Pick the exact runtime the version declares. Newer Java is not a safe
 * substitute for legacy versions (1.8.9 fails on Java 21), so a missing exact
 * major must reach the auto-installer instead of silently using the newest.
 */
export function pickJava(runtimes, requiredMajor) {
  if (runtimes.length === 0) return null;
  if (!requiredMajor) return runtimes[0];
  return runtimes.find((runtime) => runtime.major === requiredMajor) ?? null;
}
