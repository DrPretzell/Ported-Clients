import { afterEach, describe, expect, test } from "bun:test";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { createWebEngine } from "../../server/engine.js";
import { makeZip } from "../helpers/zip.js";

const dirs = [];

async function tempDir() {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "pretzel-engine-"));
  dirs.push(dir);
  return dir;
}

afterEach(async () => {
  for (const dir of dirs.splice(0)) await fs.rm(dir, { recursive: true, force: true });
});

describe("web engine", () => {
  test("imports a zip with index.html at the root", async () => {
    const home = await tempDir();
    const engine = createWebEngine(path.join(home, "web-engine"));

    const zip = makeZip({ "index.html": "<h1>engine</h1>", "js/main.js": "1" });
    const file = new File([zip], "build.zip", { type: "application/zip" });
    const status = await engine.install(file);

    expect(status.installed).toBe(true);
    expect(status.entry).toBe("index.html");
    expect(status.files).toBe(2);
    expect(status.importedFiles).toBe(2);

    const response = await engine.serve("/game/index.html");
    expect(response.status).toBe(200);
    expect(await response.text()).toBe("<h1>engine</h1>");
    expect(response.headers.get("content-type")).toContain("text/html");
  });

  test("imports a zip with one top-level folder and replaces the old build", async () => {
    const home = await tempDir();
    const engine = createWebEngine(path.join(home, "web-engine"));

    await engine.install(new File([makeZip({ "a/index.html": "first" })], "first.zip"));
    const status = await engine.install(new File([makeZip({ "b/index.html": "second", "b/x.js": "y" })], "second.zip"));

    expect(status.files).toBe(2);
    expect(await (await engine.serve("/game/")).text()).toBe("second");
  });

  test("rejects a zip without index.html", async () => {
    const home = await tempDir();
    const engine = createWebEngine(path.join(home, "web-engine"));
    const file = new File([makeZip({ "readme.txt": "no game" })], "bad.zip");
    await expect(engine.install(file)).rejects.toThrow(/index\.html/);
  });

  test("removes the engine", async () => {
    const home = await tempDir();
    const engine = createWebEngine(path.join(home, "web-engine"));
    await engine.install(new File([makeZip({ "index.html": "x" })], "build.zip"));
    const status = await engine.remove();
    expect(status.installed).toBe(false);
    expect(await engine.status()).toMatchObject({ installed: false, files: 0 });
  });

  test("does not serve paths outside the engine folder", async () => {
    const home = await tempDir();
    const engine = createWebEngine(path.join(home, "web-engine"));
    await engine.install(new File([makeZip({ "index.html": "x" })], "build.zip"));
    const response = await engine.serve("/game/../../accounts.json");
    expect(response.status).toBe(403);
  });
});
