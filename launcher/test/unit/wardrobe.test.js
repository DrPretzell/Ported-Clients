import { afterEach, describe, expect, test } from "bun:test";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import {
  CAPE_CHOICES,
  DEFAULT_SKIN_FILES,
  MOD_FILE,
  PACK_ID,
  applyWardrobe,
  clearWardrobe,
  cosmeticJvmArgs,
  normalizeSelection,
  readSkinSheet,
  withResourcePack,
  withoutResourcePack,
} from "../../cosmetics/wardrobe.js";

const roots = [];
const assets = path.join(import.meta.dir, "../../cosmetics/assets");

async function tempRoot() {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "oneclient-wardrobe-"));
  roots.push(dir);
  return dir;
}

afterEach(async () => {
  while (roots.length) await fs.rm(roots.pop(), { recursive: true, force: true });
});

const assetsDir = path.join(import.meta.dir, "..", "..", "cosmetics", "assets");
const modJar = path.join(import.meta.dir, "..", "..", "cosmetics", "dist", MOD_FILE);

describe("wardrobe catalogue", () => {
  test("offers every cape texture that ships with the client", async () => {
    const files = await fs.readdir(path.join(assetsDir, "capes"));
    const ids = files.filter((name) => name.endsWith(".png")).map((name) => name.slice(0, -4));
    expect(CAPE_CHOICES[0]).toBe("none");
    expect([...CAPE_CHOICES].sort()).toEqual(["none", ...ids].sort());
    expect(ids.length).toBeGreaterThanOrEqual(25);
  });

  test("keeps a known skin and cape", () => {
    expect(normalizeSelection({ skin: "alex", cape: "turtle" })).toEqual({ skin: "alex", cape: "turtle", skinUrl: "" });
  });

  test("falls back instead of passing an unknown cape to the mod", () => {
    expect(normalizeSelection({ skin: "hero", cape: "nope" })).toEqual({ skin: "steve", cape: "none", skinUrl: "" });
    expect(normalizeSelection(undefined)).toEqual({ skin: "steve", cape: "none", skinUrl: "" });
  });

  test("carries a sheet only for a custom body", () => {
    expect(normalizeSelection({ skin: "custom", skinUrl: "https://example.test/a.png" })).toEqual({
      skin: "custom",
      cape: "none",
      skinUrl: "https://example.test/a.png",
    });
    expect(normalizeSelection({ skin: "steve", skinUrl: "https://example.test/a.png" }).skinUrl).toBe("");
  });

  test("covers both models of all nine default characters", () => {
    expect(DEFAULT_SKIN_FILES).toHaveLength(18);
    expect(DEFAULT_SKIN_FILES).toContain("assets/minecraft/textures/entity/player/wide/steve.png");
    expect(DEFAULT_SKIN_FILES).toContain("assets/minecraft/textures/entity/player/slim/alex.png");
  });
});

describe("wardrobe launch arguments", () => {
  test("names the player, body and cape", () => {
    expect(cosmeticJvmArgs({ player: "Passmoon", skin: "alex", cape: "gold" })).toEqual([
      "-Doneclient.cosmetics.player=Passmoon",
      "-Doneclient.cosmetics.skin=alex",
      "-Doneclient.cosmetics.cape=gold",
    ]);
  });

  test("sends nothing without a player", () => {
    expect(cosmeticJvmArgs({ skin: "steve", cape: "gold" })).toEqual([]);
  });

  test("never forwards an unknown cape", () => {
    expect(cosmeticJvmArgs({ player: "P", cape: "../../etc/passwd" })).toContain("-Doneclient.cosmetics.cape=none");
  });
});

describe("options.txt", () => {
  test("adds the pack without touching other settings", () => {
    const before = 'version:3465\nresourcePacks:["vanilla","file/Other"]\nlang:en_us\n';
    const after = withResourcePack(before);
    expect(after).toContain("version:3465");
    expect(after).toContain("lang:en_us");
    expect(after).toContain(JSON.stringify(["vanilla", "file/Other", PACK_ID]));
  });

  test("never adds the pack twice", () => {
    const once = withResourcePack("resourcePacks:[]");
    expect(withResourcePack(once)).toBe(once);
  });

  test("creates the list when the file has none", () => {
    expect(withResourcePack("lang:en_us\n")).toBe(`lang:en_us\nresourcePacks:${JSON.stringify([PACK_ID])}\n`);
  });

  test("removes only the wardrobe entry", () => {
    const text = `resourcePacks:${JSON.stringify(["vanilla", PACK_ID])}`;
    expect(withoutResourcePack(text)).toBe('resourcePacks:["vanilla"]');
  });
});

describe("staging the wardrobe", () => {
  test("writes the skin pack, enables it and copies the mod on Fabric", async () => {
    const gameDir = await tempRoot();
    const staged = await applyWardrobe({
      gameDir,
      loader: "fabric",
      selection: { skin: "alex", cape: "turtle" },
      assetsDir,
      modJar,
    });

    expect(staged).toEqual({
      skin: "alex",
      cape: "turtle",
      skinUrl: "",
      sheet: true,
      mod: path.join(gameDir, "mods", MOD_FILE),
    });
    for (const relative of DEFAULT_SKIN_FILES) {
      const written = await fs.readFile(path.join(gameDir, "resourcepacks", "OneClientWardrobe", relative));
      const sheet = await fs.readFile(path.join(assetsDir, "skins", "alex.png"));
      expect(written.equals(sheet)).toBe(true);
    }
    expect(await fs.readFile(path.join(gameDir, "options.txt"), "utf8")).toContain(PACK_ID);
    expect((await fs.stat(path.join(gameDir, "mods", MOD_FILE))).size).toBeGreaterThan(0);
  });

  test("leaves vanilla instances without the mod but with the pack", async () => {
    const gameDir = await tempRoot();
    const staged = await applyWardrobe({
      gameDir,
      loader: "vanilla",
      selection: { skin: "steve", cape: "gold" },
      assetsDir,
      modJar,
    });
    expect(staged.mod).toBeNull();
    await expect(fs.stat(path.join(gameDir, "mods", MOD_FILE))).rejects.toThrow();
    expect(await fs.stat(path.join(gameDir, "resourcepacks", "OneClientWardrobe", "pack.mcmeta"))).toBeTruthy();
  });

  test("writes an uploaded custom sheet for the mod and the defaults", async () => {
    const gameDir = await tempRoot();
    const sheet = await fs.readFile(path.join(assetsDir, "skins", "steve.png"));
    const staged = await applyWardrobe({
      gameDir,
      loader: "fabric",
      selection: { skin: "custom", skinUrl: `data:image/png;base64,${sheet.toString("base64")}`, cape: "gold" },
      assetsDir,
      modJar,
    });
    expect(staged.skin).toBe("custom");
    const custom = await fs.readFile(
      path.join(gameDir, "resourcepacks", "OneClientWardrobe", "assets/oneclient/textures/skins/custom.png"),
    );
    expect(custom.equals(sheet)).toBe(true);
    const fallback = await fs.readFile(
      path.join(gameDir, "resourcepacks", "OneClientWardrobe", DEFAULT_SKIN_FILES[0]),
    );
    expect(fallback.equals(sheet)).toBe(true);
  });

  test("a broken custom skin falls back to the bundled sheet", async () => {
    const gameDir = await tempRoot();
    await applyWardrobe({
      gameDir,
      loader: "vanilla",
      selection: { skin: "custom", skinUrl: "https://example.test/not-a-skin.png", cape: "none" },
      assetsDir,
      modJar,
    });
    const written = await fs.readFile(
      path.join(gameDir, "resourcepacks", "OneClientWardrobe", DEFAULT_SKIN_FILES[0]),
    );
    const steve = await fs.readFile(path.join(assetsDir, "skins", "steve.png"));
    expect(written.equals(steve)).toBe(true);
  });

  test("clearing removes the pack, the mod and the options entry", async () => {
    const gameDir = await tempRoot();
    await applyWardrobe({ gameDir, loader: "fabric", selection: { skin: "steve", cape: "gold" }, assetsDir, modJar });
    await clearWardrobe({ gameDir });

    const options = await fs.readFile(path.join(gameDir, "options.txt"), "utf8");
    expect(options).not.toContain(PACK_ID);
    await expect(fs.stat(path.join(gameDir, "resourcepacks", "OneClientWardrobe"))).rejects.toThrow();
    await expect(fs.stat(path.join(gameDir, "mods", MOD_FILE))).rejects.toThrow();
  });

  test("a downloaded sheet is kept, so a later launch with no network still wears it", async () => {
    const png = await fs.readFile(path.join(assets, "skins", "alex.png"));
    let hits = 0;
    const server = Bun.serve({
      port: 0,
      hostname: "127.0.0.1",
      fetch() {
        hits += 1;
        return new Response(png, { headers: { "content-type": "image/png" } });
      },
    });
    try {
      const cacheDir = await tempRoot();
      const url = `http://127.0.0.1:${server.port}/alex.png`;
      const online = await readSkinSheet({ skin: "custom", skinUrl: url }, assets, cacheDir);
      expect(online.equals(png)).toBe(true);

      // The same URL, now unreachable: the cached sheet has to win over Steve.
      server.stop(true);
      const offline = await readSkinSheet({ skin: "custom", skinUrl: url }, assets, cacheDir);
      expect(offline.equals(png)).toBe(true);
      expect(hits).toBe(1);

      // A torn or junk cache file must be refused, not worn.
      const [cachedName] = await fs.readdir(cacheDir);
      await fs.writeFile(path.join(cacheDir, cachedName), Buffer.from("not a skin at all", "utf8"));
      const recovered = await readSkinSheet({ skin: "custom", skinUrl: url }, assets, cacheDir);
      const steve = await fs.readFile(path.join(assets, "skins", "steve.png"));
      expect(recovered.equals(steve)).toBe(true);
    } finally {
      server.stop(true);
    }
  });

  test("a custom sheet that is not a 64-wide skin is refused", async () => {
    // A valid PNG signature with a 32x32 IHDR: an avatar, not a body sheet.
    const png = Buffer.from("89504e470d0a1a0a0000000d4948445200000020000000200806000000", "hex");
    const server = Bun.serve({
      port: 0,
      hostname: "127.0.0.1",
      fetch: () => new Response(png, { headers: { "content-type": "image/png" } }),
    });
    try {
      const sheet = await readSkinSheet(
        { skin: "custom", skinUrl: `http://127.0.0.1:${server.port}/wrong.png` },
        assets,
        await tempRoot(),
      );
      const steve = await fs.readFile(path.join(assets, "skins", "steve.png"));
      expect(sheet.equals(steve)).toBe(true);
    } finally {
      server.stop(true);
    }
  });

  test("the wardrobe catalogue and the shipped cape textures stay in sync", async () => {
    const source = await fs.readFile(path.join(import.meta.dir, "../../web/src/lib/cosmetics.ts"), "utf8");
    const start = source.indexOf("export const CAPES");
    const end = source.indexOf("\n];", start);
    const ids = [...source.slice(start, end).matchAll(/\{ id: "([a-z0-9_]+)"/g)].map((match) => match[1]);
    expect(ids.length).toBeGreaterThan(10);
    expect(ids.slice().sort()).toEqual([...CAPE_CHOICES].sort());
  });
});
