import { describe, expect, test } from "bun:test";
import { buildPlan, planFileList } from "../../src/plan.js";
import { getPlatform } from "../../src/platform.js";

const catalog = {
  id: "5",
  objects: {
    "minecraft/sounds/click.ogg": { hash: "aa11", size: 3 },
    "minecraft/lang/en_us.json": { hash: "bb22", size: 4 },
  },
};

const fakeFetch = async () => ({ ok: true, json: async () => catalog });

function version() {
  return {
    id: "1.20.1-test",
    type: "release",
    mainClass: "net.minecraft.client.main.Main",
    assets: "5",
    javaVersion: { majorVersion: 17 },
    assetIndex: { id: "5", url: "https://piston-meta.invalid/5.json", size: 400 },
    downloads: {
      client: { url: "https://piston-data.invalid/client.jar", size: 100, sha1: "clienthash" },
    },
    logging: {
      client: {
        argument: "-Dlog4j.configurationFile=${path}",
        file: { id: "client-1.12.xml", url: "https://piston-data.invalid/log.xml", size: 10, sha1: "loghash" },
      },
    },
    libraries: [
      {
        name: "org.lwjgl:lwjgl:3.3.1",
        downloads: {
          artifact: {
            path: "org/lwjgl/lwjgl/3.3.1/lwjgl-3.3.1.jar",
            url: "https://libraries.invalid/lwjgl.jar",
            size: 50,
            sha1: "lwjgl",
          },
        },
      },
      {
        name: "org.lwjgl:lwjgl:3.3.1:natives-linux",
        rules: [{ action: "allow", os: { name: "linux" } }],
        downloads: {
          artifact: {
            path: "org/lwjgl/lwjgl/3.3.1/lwjgl-3.3.1-natives-linux.jar",
            url: "https://libraries.invalid/natives-linux.jar",
            size: 20,
            sha1: "nativesLinux",
          },
        },
      },
      {
        name: "ca.weblite:java-objc-bridge:1.1",
        rules: [{ action: "allow", os: { name: "osx" } }],
        downloads: {
          artifact: {
            path: "ca/weblite/java-objc-bridge/1.1/java-objc-bridge-1.1.jar",
            url: "https://libraries.invalid/objc.jar",
            size: 500,
            sha1: "objc",
          },
        },
      },
      {
        name: "org.lwjgl.lwjgl:lwjgl-platform:2.9.4",
        natives: { windows: "natives-windows", linux: "natives-linux" },
        downloads: {
          artifact: {
            path: "org/lwjgl/lwjgl/lwjgl-platform/2.9.4/lwjgl-platform-2.9.4.jar",
            url: "https://libraries.invalid/platform.jar",
            size: 30,
            sha1: "platform",
          },
          classifiers: {
            "natives-windows": {
              path: "org/lwjgl/lwjgl/lwjgl-platform/2.9.4/lwjgl-platform-2.9.4-natives-windows.jar",
              url: "https://libraries.invalid/natives-windows.jar",
              size: 7,
              sha1: "nativesWindows",
            },
          },
        },
      },
      {
        name: "com.example:not-downloadable:1.0",
        downloadable: false,
        downloads: { artifact: { path: "x.jar", url: "https://libraries.invalid/x.jar", size: 1, sha1: "x" } },
      },
      // Fabric-style loader library: Maven base URL, no resolved download.
      {
        name: "io.example:loader:2.0.1",
        url: "https://maven.fabricmc.net/",
        sha1: "loaderhash",
        size: 11,
      },
    ],
  };
}

describe("download planning (port of plan_downloads)", () => {
  test("filters libraries by platform and keeps natives extractable", async () => {
    const plan = await buildPlan({
      version: version(),
      platform: getPlatform("windows-x64"),
      fetchImpl: fakeFetch,
    });

    const names = plan.files.map((file) => file.name);
    expect(names).toContain("org.lwjgl:lwjgl:3.3.1");
    expect(names).toContain("org.lwjgl.lwjgl:lwjgl-platform:2.9.4");
    expect(names).toContain("org.lwjgl.lwjgl:lwjgl-platform:2.9.4:natives-windows");
    expect(names).not.toContain("org.lwjgl:lwjgl:3.3.1:natives-linux");
    expect(names).not.toContain("ca.weblite:java-objc-bridge:1.1");
    expect(names).not.toContain("com.example:not-downloadable:1.0");

    expect(plan.counts.excludedLibraries).toBe(2);
    expect(plan.counts.natives).toBe(1);
    expect(plan.natives[0].extract).toBe(true);

    const loader = plan.libraries.find((library) => library.name === "io.example:loader:2.0.1");
    expect(loader.url).toBe("https://maven.fabricmc.net/io/example/loader/2.0.1/loader-2.0.1.jar");
    expect(loader.size).toBe(11);
    expect(loader.sha1).toBe("loaderhash");
  });

  test("totals match the manifest sizes", async () => {
    const plan = await buildPlan({
      version: version(),
      platform: getPlatform("windows-x64"),
      fetchImpl: fakeFetch,
    });

    expect(plan.totals.client).toBe(100);
    expect(plan.totals.logging).toBe(10);
    expect(plan.totals.libraries).toBe(91); // 50 + 30 + 11
    expect(plan.totals.natives).toBe(7);
    expect(plan.totals.assets).toBe(7);
    expect(plan.totals.all).toBe(215);
    expect(plan.counts.assets).toBe(2);
    expect(plan.assetIndex.id).toBe("5");
    expect(plan.assetIndex.raw).toBe(catalog);
  });

  test("asset objects land on the hashed path", async () => {
    const plan = await buildPlan({
      version: version(),
      platform: getPlatform("windows-x64"),
      fetchImpl: fakeFetch,
    });
    const asset = plan.assets[0];
    expect(asset.relPath).toBe("assets/objects/aa/aa11");
    expect(asset.url).toBe("https://resources.download.minecraft.net/aa/aa11");
    expect(asset.sha1).toBe("aa11");
  });

  test("client and log config are planned", async () => {
    const plan = await buildPlan({
      version: version(),
      platform: getPlatform("windows-x64"),
      fetchImpl: fakeFetch,
    });
    expect(plan.client[0].relPath).toBe("versions/1.20.1-test/1.20.1-test.jar");
    expect(plan.logging[0].relPath).toBe("assets/log_configs/client-1.12.xml");
  });

  test("the full file list covers every category once", async () => {
    const plan = await buildPlan({
      version: version(),
      platform: getPlatform("windows-x64"),
      fetchImpl: fakeFetch,
    });
    const list = planFileList(plan);
    expect(list).toHaveLength(1 + 3 + 1 + 1 + 2);
    expect(new Set(list.map((file) => file.relPath)).size).toBe(list.length);
  });

  test("a Linux plan swaps the natives classifier", async () => {
    const plan = await buildPlan({
      version: version(),
      platform: getPlatform("linux-x64"),
      fetchImpl: fakeFetch,
    });
    const names = plan.files.map((file) => file.name);
    expect(names).toContain("org.lwjgl:lwjgl:3.3.1:natives-linux");
    expect(names).not.toContain("org.lwjgl.lwjgl:lwjgl-platform:2.9.4:natives-windows");
  });

  test("legacy asset layouts warn instead of pretending to be covered", async () => {
    const legacy = version();
    legacy.assets = "pre-1.6";
    legacy.assetIndex = { id: "pre-1.6", url: "" };
    const plan = await buildPlan({ version: legacy, platform: getPlatform("windows-x64"), fetchImpl: fakeFetch });
    expect(plan.warnings.join(" ")).toContain("pre-1.6");
    expect(plan.assets).toHaveLength(0);
  });
});
