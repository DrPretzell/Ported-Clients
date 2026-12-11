#!/usr/bin/env bun
/**
 * Static mode: the built OneClient client with no bridge.
 *
 * Everything that is pure browser logic still works (Java planning, accounts,
 * servers, settings). Install, launch, Microsoft sign-in and engine import need
 * the bridge and are shown as offline.
 *
 * A Web Edition build can be shipped by placing it in web/public/game before
 * `bun run build`; it ends up in web/dist/game and is served here.
 *
 * Run: bun run serve:static   (http://127.0.0.1:5178)
 */
import fs from "node:fs/promises";
import path from "node:path";
import { contentType } from "./mime.js";

const PORT = Number(process.env.PORT ?? 5178);
const HOST = process.env.HOST ?? "127.0.0.1";
const DIST = path.resolve(import.meta.dir, "..", "web", "dist");
const GAME = path.join(DIST, "game");

function inside(base, target) {
  const relative = path.relative(base, target);
  return relative === "" || (!relative.startsWith("..") && !path.isAbsolute(relative));
}

async function serveFile(base, relative, fallback) {
  const target = path.normalize(path.join(base, relative));
  if (!inside(base, target)) return new Response("Forbidden", { status: 403 });

  try {
    const data = await fs.readFile(target);
    return new Response(data, {
      headers: { "Content-Type": contentType(target), "Cache-Control": "no-store" },
    });
  } catch {
    if (!path.extname(target) && fallback) {
      try {
        const index = await fs.readFile(fallback);
        return new Response(index, {
          headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" },
        });
      } catch {
        // Fall through.
      }
    }
    return new Response("Not found", { status: 404 });
  }
}

const server = Bun.serve({
  hostname: HOST,
  port: PORT,
  async fetch(request) {
    const url = new URL(request.url);
    if (url.pathname.startsWith("/api/")) {
      return new Response(JSON.stringify({ error: "The bridge is not running in static mode." }), {
        status: 503,
        headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
      });
    }
    if (url.pathname === "/game" || url.pathname.startsWith("/game/")) {
      return serveFile(GAME, url.pathname.replace(/^\/game\/?/, ""), path.join(GAME, "index.html"));
    }
    return serveFile(DIST, url.pathname === "/" ? "index.html" : url.pathname.replace(/^\/+/, ""), path.join(DIST, "index.html"));
  },
});

console.log(`\n  OneClient — static mode (no bridge)`);
console.log(`  http://${HOST}:${server.port}`);
console.log(`  Bundle: ${DIST}\n`);
