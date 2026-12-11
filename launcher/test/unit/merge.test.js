import { describe, expect, test } from "bun:test";
import { applyFabric, mergeVersion } from "../../src/version.js";

const parent = {
  id: "1.20.1",
  type: "release",
  mainClass: "net.minecraft.client.main.Main",
  assets: "5",
  assetIndex: { id: "5", url: "https://piston-meta.invalid/5.json" },
  javaVersion: { majorVersion: 17 },
  downloads: { client: { url: "https://piston-data.invalid/client.jar", size: 1, sha1: "a" } },
  arguments: {
    game: ["--username", "${auth_player_name}"],
    jvm: ["-cp", "${classpath}"],
  },
  libraries: [{ name: "org.lwjgl:lwjgl:3.3.1" }],
};

describe("version inheritance merge", () => {
  test("the child wins for scalars and libraries are appended", () => {
    const child = {
      id: "1.20.1-fabric",
      mainClass: "net.fabricmc.loader.impl.launch.knot.KnotClient",
      libraries: [{ name: "net.fabricmc:fabric-loader:0.16.10" }],
      arguments: { game: ["--fabric"], jvm: ["-DFabricMcEmu=1"] },
      inheritedFrom: "1.20.1",
    };
    const merged = mergeVersion(child, parent);

    expect(merged.id).toBe("1.20.1-fabric");
    expect(merged.mainClass).toBe("net.fabricmc.loader.impl.launch.knot.KnotClient");
    expect(merged.libraries.map((library) => library.name)).toEqual([
      "org.lwjgl:lwjgl:3.3.1",
      "net.fabricmc:fabric-loader:0.16.10",
    ]);
    expect(merged.arguments.jvm).toEqual(["-cp", "${classpath}", "-DFabricMcEmu=1"]);
    expect(merged.arguments.game).toEqual(["--username", "${auth_player_name}", "--fabric"]);
    expect(merged.inheritedFrom).toBeUndefined();
    expect(merged.assets).toBe("5");
  });

  test("a child keeps the parent's java requirement", () => {
    const merged = mergeVersion({ id: "child", inheritedFrom: "1.20.1" }, parent);
    expect(merged.javaVersion).toEqual({ majorVersion: 17 });
  });
});

describe("Fabric profile merge", () => {
  const profile = {
    id: "fabric-loader-0.16.10-1.20.1",
    inheritsFrom: "1.20.1",
    mainClass: "net.fabricmc.loader.impl.launch.knot.KnotClient",
    arguments: {
      game: [],
      jvm: ["-XX:+UnlockDiagnosticVMOptions", "-DFabricMcEmu= net.minecraft.client.main.Main "],
    },
    libraries: [
      { name: "org.ow2.asm:asm:9.7.1" },
      { name: "net.fabricmc:fabric-loader:0.16.10" },
    ],
  };

  test("the loader main class and libraries land on top of vanilla", () => {
    const merged = applyFabric(parent, profile, "0.16.10");
    expect(merged.id).toBe("1.20.1-fabric0.16.10");
    expect(merged.mainClass).toBe("net.fabricmc.loader.impl.launch.knot.KnotClient");
    expect(merged.libraries).toHaveLength(3);
    expect(merged.assets).toBe("5");
    expect(merged.downloads.client.url).toContain("client.jar");
    expect(merged.arguments.jvm[0]).toBe("-XX:+UnlockDiagnosticVMOptions");
    expect(merged.arguments.jvm).toContain("-cp");
    expect(merged.fabric).toEqual({ loader: "0.16.10", vanilla: "1.20.1" });
  });

  test("merging does not mutate the vanilla manifest", () => {
    const before = JSON.stringify(parent);
    applyFabric(parent, profile, "0.16.10");
    expect(JSON.stringify(parent)).toBe(before);
  });
});
