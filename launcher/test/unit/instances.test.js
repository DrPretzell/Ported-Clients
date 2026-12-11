import { describe, expect, test } from "bun:test";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { discoverInstances, hostPlatformId, inferFromLog, readInstanceMeta, saveInstanceMeta } from "../../server/instances.js";

async function tempRoot() {
  return fs.mkdtemp(path.join(os.tmpdir(), "oneclient-instances-"));
}

async function makeInstance(root, id, { meta, log } = {}) {
  const dir = path.join(root, id);
  await fs.mkdir(path.join(dir, "logs"), { recursive: true });
  if (meta) await fs.writeFile(path.join(dir, "oneclient-instance.json"), JSON.stringify(meta));
  if (log) await fs.writeFile(path.join(dir, "logs", "latest.log"), log);
  return dir;
}

describe("instance discovery", () => {
  test("reads metadata written for an instance", async () => {
    const root = await tempRoot();
    try {
      const dir = await makeInstance(root, "minecraft-26-1-2-a1b2", {
        meta: { id: "minecraft-26-1-2-a1b2", versionId: "26.1.2", loader: "fabric", loaderVersion: "0.20.1", memoryMb: 4096 },
      });
      expect((await readInstanceMeta(dir)).loaderVersion).toBe("0.20.1");
      const [instance] = await discoverInstances(root, "windows-x64");
      expect(instance).toMatchObject({
        id: "minecraft-26-1-2-a1b2",
        versionId: "26.1.2",
        loader: "fabric",
        loaderVersion: "0.20.1",
        platformId: "windows-x64",
      });
    } finally {
      await fs.rm(root, { recursive: true, force: true });
    }
  });

  test("infers a version from an older instance's game log", async () => {
    const root = await tempRoot();
    try {
      await makeInstance(root, "minecraft-1-20-5-c3d4", {
        log: "[12:00:00] [main/INFO]: Loading Minecraft 1.20.5 with Fabric Loader 0.15.11\n",
      });
      const [instance] = await discoverInstances(root);
      expect(instance).toMatchObject({ versionId: "1.20.5", loader: "fabric", loaderVersion: "0.15.11" });
      expect(instance.lastPlayed).toBeGreaterThan(0);
    } finally {
      await fs.rm(root, { recursive: true, force: true });
    }
  });

  test("keeps metadata when adding a launch timestamp", async () => {
    const root = await tempRoot();
    try {
      const dir = await makeInstance(root, "minecraft-26-1-2-e5f6", {
        meta: { id: "minecraft-26-1-2-e5f6", versionId: "26.1.2", loader: "fabric", loaderVersion: "0.20.1" },
      });
      await saveInstanceMeta(dir, { lastPlayed: 123456789 });
      const meta = await readInstanceMeta(dir);
      expect(meta.versionId).toBe("26.1.2");
      expect(meta.lastPlayed).toBe(123456789);
    } finally {
      await fs.rm(root, { recursive: true, force: true });
    }
  });

  test("skips folders that are not launchable instances", async () => {
    const root = await tempRoot();
    try {
      await fs.mkdir(path.join(root, "not-an-instance"), { recursive: true });
      await makeInstance(root, "unversioned-instance", { meta: { name: "Test" } });
      expect(await discoverInstances(root)).toEqual([]);
      expect(await inferFromLog(path.join(root, "not-an-instance"))).toBeNull();
    } finally {
      await fs.rm(root, { recursive: true, force: true });
    }
  });

  test("maps the host to a plan platform id", () => {
    expect(hostPlatformId("win32", "x64")).toBe("windows-x64");
    expect(hostPlatformId("win32", "arm64")).toBe("windows-arm64");
    expect(hostPlatformId("darwin", "arm64")).toBe("osx-arm64");
    expect(hostPlatformId("linux", "x64")).toBe("linux-x64");
  });
});
