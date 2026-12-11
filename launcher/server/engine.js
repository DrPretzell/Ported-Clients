/**
 * Web Edition engine hosting.
 *
 * The launcher never ships someone else's Minecraft build and never invents one.
 * A user imports their own legally obtained browser build (Eaglercraft or any
 * project that serves an index.html); these files live under the OneClient data
 * folder, are served from /game/, and make Web Edition usable offline.
 */
import fs from "node:fs/promises";
import path from "node:path";
import { contentType } from "./mime.js";
import { extractZip, readZip } from "./zip.js";

const MAX_ZIP_BYTES = 512 * 1024 * 1024;

async function walk(base, current, output) {
  let entries;
  try {
    entries = await fs.readdir(current, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    const target = path.join(current, entry.name);
    if (entry.isDirectory()) {
      await walk(base, target, output);
    } else if (entry.isFile()) {
      const stat = await fs.stat(target).catch(() => null);
      if (!stat) continue;
      output.push({
        name: path.relative(base, target).split(path.sep).join("/"),
        size: stat.size,
        mtime: stat.mtimeMs,
      });
    }
  }
}

function isInside(base, target) {
  const relative = path.relative(base, target);
  return relative === "" || (!relative.startsWith("..") && !path.isAbsolute(relative));
}

export function createWebEngine(dir) {
  let cached = null;
  let cachedAt = 0;

  async function status(force = false) {
    if (!force && cached && Date.now() - cachedAt < 4000) return cached;

    const all = [];
    await walk(dir, dir, all);
    const entry = all.some((file) => file.name === "index.html") ? "index.html" : null;
    const top = new Set(all.map((file) => file.name.split("/")[0]));
    const bytes = all.reduce((sum, file) => sum + file.size, 0);
    const updatedAt = all.reduce((latest, file) => Math.max(latest, file.mtime), 0);

    cached = {
      installed: Boolean(entry),
      entry,
      dir,
      files: all.length,
      bytes,
      updatedAt: updatedAt || null,
      topLevel: [...top].slice(0, 24),
      largest: [...all].sort((a, b) => b.size - a.size).slice(0, 6).map((file) => ({ name: file.name, size: file.size })),
    };
    cachedAt = Date.now();
    return cached;
  }

  async function install(file) {
    if (!file || typeof file.arrayBuffer !== "function") throw new Error("Choose a .zip file to import.");
    if (!/\.zip$/i.test(file.name ?? "")) throw new Error("Web Edition builds must be imported as a .zip file.");
    if (file.size > MAX_ZIP_BYTES) throw new Error("That zip is larger than 512 MB.");

    const buffer = new Uint8Array(await file.arrayBuffer());
    const entries = readZip(buffer);
    if (entries.length === 0) throw new Error("That zip is empty.");

    const rootEntry = entries.some((entry) => entry.name === "index.html");
    let prefix = "";
    let tops = [];
    if (!rootEntry) {
      tops = [...new Set(entries.map((entry) => entry.name.split("/")[0]))];
      if (tops.length !== 1) {
        throw new Error("The zip must contain index.html at its root, or inside exactly one top-level folder.");
      }
      prefix = tops[0];
      if (!entries.some((entry) => entry.name === `${prefix}/index.html`)) {
        throw new Error(`The zip folder "${prefix}" does not contain an index.html.`);
      }
    }

    const staging = path.join(path.dirname(dir), `web-engine-staging-${Date.now()}`);
    await fs.rm(staging, { recursive: true, force: true });
    await fs.mkdir(staging, { recursive: true });

    try {
      const result = await extractZip(buffer, staging, prefix);
      const entry = path.join(staging, "index.html");
      const stat = await fs.stat(entry).catch(() => null);
      if (!stat?.isFile()) throw new Error("The imported build has no readable index.html.");

      await fs.rm(dir, { recursive: true, force: true });
      await fs.rename(staging, dir);
      cached = null;
      return { ...(await status(true)), importedFiles: result.written };
    } catch (error) {
      await fs.rm(staging, { recursive: true, force: true }).catch(() => {});
      throw error;
    }
  }

  async function remove() {
    await fs.rm(dir, { recursive: true, force: true });
    cached = null;
    return status(true);
  }

  async function serve(pathname) {
    const info = await status();
    if (!info.installed) return new Response("Web Edition engine is not installed.", { status: 404 });

    let relative;
    try {
      relative = decodeURIComponent(pathname.replace(/^\/game\/?/, ""));
    } catch {
      return new Response("Bad request", { status: 400 });
    }

    if (!relative || relative.endsWith("/")) relative += "index.html";
    const target = path.resolve(dir, ...relative.split("/").filter(Boolean));
    if (!isInside(path.resolve(dir), target)) return new Response("Forbidden", { status: 403 });

    let file = target;
    let stat = await fs.stat(file).catch(() => null);
    if (!stat?.isFile() && !path.extname(relative)) {
      file = path.join(dir, "index.html");
      stat = await fs.stat(file).catch(() => null);
    }
    if (!stat?.isFile()) return new Response("Not found", { status: 404 });

    const data = await fs.readFile(file);
    return new Response(data, {
      headers: {
        "Content-Type": contentType(file),
        "Cache-Control": "no-store",
        "Cross-Origin-Resource-Policy": "same-origin",
        "X-Content-Type-Options": "nosniff",
      },
    });
  }

  return { dir, status, install, remove, serve };
}
