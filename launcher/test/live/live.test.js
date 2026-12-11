/**
 * Live checks against Mojang's real metadata. Opt in with:
 *   bun run test:live
 */
import { describe, expect, test } from "bun:test";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";
import { applyFabric, loadFabricProfile, loadManifest, resolveVersion } from "../../src/version.js";
import { buildPlan } from "../../src/plan.js";
import { getPlatform } from "../../src/platform.js";
import { buildLaunch } from "../../src/launch.js";
import { ensureInstalled, toAbs } from "../../server/installer.js";

const live = process.env.ONECLIENT_LIVE === "1";

(live ? describe : describe.skip)("live Mojang metadata", () => {
  test(
    "1.20.1 resolves, plans and produces a launch command",
    async () => {
      const manifest = await loadManifest();
      const version = await resolveVersion({ id: "1.20.1", manifest });
      expect(version.mainClass).toBe("net.minecraft.client.main.Main");
      expect(version.javaVersion.majorVersion).toBe(17);

      const plan = await buildPlan({ version, platform: getPlatform("windows-x64") });
      expect(plan.counts.assets).toBeGreaterThan(2000);
      expect(plan.counts.libraries).toBeGreaterThan(40);
      expect(plan.totals.assets).toBeGreaterThan(100 * 1024 * 1024);
      expect(plan.files.some((file) => file.name.includes("lwjgl"))).toBe(true);

      const launch = buildLaunch({
        version,
        platform: getPlatform("windows-x64"),
        dirs: {
          gameDir: "C:\\games\\oneclient",
          librariesDir: "C:\\games\\oneclient\\libraries",
          assetsDir: "C:\\games\\oneclient\\assets",
          nativesDir: "C:\\games\\oneclient\\natives\\1.20.1",
          clientJar: "C:\\games\\oneclient\\versions\\1.20.1\\1.20.1.jar",
          logConfig: "C:\\games\\oneclient\\assets\\log_configs\\client-1.12.xml",
        },
        session: {
          username: "Steve",
          uuid: "069a79f4-44e9-4726-a5be-fca90e38aaf5",
          accessToken: "0",
          userType: "legacy",
        },
        settings: { memoryMb: 4096, customResolution: true, width: 1600, height: 900 },
        java: { path: "javaw.exe", major: 21, arch: "amd64", totalRamMb: 32768, cpuCores: 16 },
      });

      expect(launch.mainClass).toBe("net.minecraft.client.main.Main");
      expect(launch.args).toContain("--assetIndex");
      expect(launch.args).toContain("5");
      expect(launch.args).toContain("--width");
      expect(launch.args).toContain("1600");
      expect(launch.args.some((arg) => arg.startsWith("-Djava.library.path="))).toBe(true);
      expect(launch.args).toContain("-Xmx4096M");
      expect(launch.commandLine).toContain("net.minecraft.client.main.Main");
      expect(launch.missing).toHaveLength(0);
    },
    120_000,
  );

  test("Fabric loader profiles merge onto vanilla", async () => {
    const manifest = await loadManifest();
    const vanilla = await resolveVersion({ id: "1.20.1", manifest });
    const profile = await loadFabricProfile("1.20.1", "0.16.10");
    const merged = applyFabric(vanilla, profile, "0.16.10");

    expect(merged.mainClass).toBe("net.fabricmc.loader.impl.launch.knot.KnotClient");
    expect(merged.libraries.length).toBeGreaterThan(vanilla.libraries.length);
    expect(merged.libraries.some((library) => library.name.startsWith("net.fabricmc:fabric-loader"))).toBe(true);

    const plan = await buildPlan({ version: merged, platform: getPlatform("windows-x64") });
    expect(plan.files.some((file) => file.name.startsWith("net.fabricmc:intermediary"))).toBe(true);
  }, 120_000);

  test("the installer writes one real asset object and verifies its SHA-1", async () => {
    const manifest = await loadManifest();
    const version = await resolveVersion({ id: "1.20.1", manifest });
    const full = await buildPlan({ version, platform: getPlatform("windows-x64") });
    const smallest = [...full.assets].sort((a, b) => a.size - b.size)[0];
    expect(smallest).toBeTruthy();

    const root = await fs.mkdtemp(path.join(os.tmpdir(), "oneclient-web-install-"));
    const plan = {
      ...full,
      files: [],
      client: [],
      libraries: [],
      natives: [],
      logging: [],
      assets: [smallest],
      totals: { ...full.totals, all: smallest.size },
    };

    const result = await ensureInstalled({ root, plan });
    expect(result.downloaded).toBe(1);

    const written = await fs.readFile(toAbs(root, smallest.relPath));
    expect(written.length).toBe(smallest.size);
    expect(createHash("sha1").update(written).digest("hex")).toBe(smallest.sha1);

    // A second run sees the file present and downloads nothing.
    const again = await ensureInstalled({ root, plan });
    expect(again.downloaded).toBe(0);
    expect(again.skipped).toBe(1);

    await fs.rm(root, { recursive: true, force: true });
  }, 120_000);
});
