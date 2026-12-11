/**
 * File half of the port: the bridge is what can actually write to disk.
 *
 * Uses the shared plan from `src/plan.js`, verifies every SHA-1 while writing,
 * installs atomically (`.part` then rename) and unpacks the legacy native
 * classifiers that LWJGL 2 needs on `java.library.path`.
 */
import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { planFileList } from "../src/plan.js";
import { ruleEnv } from "../src/platform.js";
import { rulesAllow } from "../src/rules.js";

export function toAbs(root, relPath) {
  return path.join(root, ...String(relPath).split("/"));
}

function sha1(bytes) {
  return createHash("sha1").update(bytes).digest("hex");
}

async function sizeOf(file) {
  try {
    const stat = await fs.stat(file);
    return stat.size;
  } catch {
    return -1;
  }
}

/** Which files of a plan are already on disk with the expected size? */
export async function checkPlan(plan, root) {
  const all = planFileList(plan);
  const missingItems = [];
  let present = 0;
  let presentBytes = 0;

  for (const item of all) {
    const size = await sizeOf(toAbs(root, item.relPath));
    const ok = item.size > 0 ? size === item.size : size >= 0;
    if (ok) {
      present += 1;
      presentBytes += item.size;
    } else {
      missingItems.push(item);
    }
  }

  const missingBytes = missingItems.reduce((sum, item) => sum + item.size, 0);
  return {
    total: all.length,
    totalBytes: plan.totals.all,
    present,
    presentBytes,
    missing: missingItems.length,
    missingBytes,
    missingList: missingItems.slice(0, 200).map((item) => ({
      name: item.name,
      kind: item.kind,
      size: item.size,
      relPath: item.relPath,
    })),
  };
}

async function pool(items, limit, worker) {
  let cursor = 0;
  const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (cursor < items.length) {
      const index = cursor;
      cursor += 1;
      await worker(items[index], index);
    }
  });
  await Promise.all(runners);
}

/**
 * Download everything the plan is missing.
 *
 * @returns {Promise<{downloaded:number, bytes:number, skipped:number}>}
 */
export async function ensureInstalled({ root, plan, onProgress, log, signal, concurrency = 6 }) {
  const all = planFileList(plan);
  const pending = [];
  let skipped = 0;
  let skippedBytes = 0;

  for (const item of all) {
    const size = await sizeOf(toAbs(root, item.relPath));
    const ok = item.size > 0 ? size === item.size : size >= 0;
    if (ok) {
      skipped += 1;
      skippedBytes += item.size;
    } else {
      pending.push(item);
    }
  }

  const pendingBytes = pending.reduce((sum, item) => sum + item.size, 0);
  let doneBytes = 0;
  let doneFiles = 0;
  let lastEmit = 0;

  const report = (name, force = false) => {
    const now = Date.now();
    if (!force && now - lastEmit < 120) return;
    lastEmit = now;
    onProgress?.({
      phase: "download",
      doneFiles,
      totalFiles: all.length,
      downloadedFiles: doneFiles - skipped,
      pendingFiles: pending.length,
      doneBytes,
      totalBytes: skippedBytes + pendingBytes,
      current: name,
    });
  };

  report("", true);

  const failures = [];
  await pool(pending, concurrency, async (item) => {
    if (failures.length > 0) return;
    const dest = toAbs(root, item.relPath);
    try {
      await fs.mkdir(path.dirname(dest), { recursive: true });
      const response = await fetch(item.url, { signal });
      if (!response.ok) throw new Error(`HTTP ${response.status} for ${item.url}`);
      const bytes = new Uint8Array(await response.arrayBuffer());
      if (item.sha1 && sha1(bytes) !== item.sha1) {
        throw new Error(`SHA-1 mismatch for ${item.name}`);
      }
      const part = `${dest}.part`;
      await fs.writeFile(part, bytes);
      await fs.rename(part, dest);
      doneFiles += 1;
      doneBytes += item.size;
      report(item.name);
    } catch (error) {
      failures.push(`${item.name}: ${error.message}`);
    }
  });

  report("", true);

  if (failures.length > 0) {
    throw new Error(`Could not download ${failures.length} file(s). First failure: ${failures[0]}`);
  }

  const natives = await extractNatives({ root, version: plan.version, platform: plan.platform, log });

  return { downloaded: pending.length, bytes: pendingBytes, skipped, natives };
}

/**
 * LWJGL 2 libraries ship their natives as a classifier jar; those files have to
 * be unpacked next to the game for `-Djava.library.path` to find them. Modern
 * (LWJGL 3) manifests carry the natives jars on the classpath instead.
 */
export async function extractNatives({ root, version, platform, log }) {
  if (!version?.libraries) return 0;
  const env = ruleEnv(platform);
  const target = path.join(root, "natives", version.id);
  let extracted = 0;

  for (const library of version.libraries) {
    if (library.rules && !rulesAllow(library.rules, env)) continue;
    const classifier = library.natives?.[platform.os];
    if (!classifier) continue;
    const download = library.downloads?.classifiers?.[classifier];
    if (!download?.path) continue;

    const jar = path.join(root, "libraries", ...download.path.split("/"));
    await fs.mkdir(target, { recursive: true });

    try {
      const proc = Bun.spawn(["tar", "-xf", jar, "-C", target], { stdout: "ignore", stderr: "pipe" });
      const code = await proc.exited;
      if (code !== 0) {
        const message = await new Response(proc.stderr).text();
        log?.(`Could not unpack natives for ${library.name}: ${message.trim() || `tar exited ${code}`}`, "warn");
      } else {
        extracted += 1;
      }
    } catch (error) {
      log?.(`Could not unpack natives for ${library.name}: ${error.message}`, "warn");
    }
  }

  return extracted;
}
