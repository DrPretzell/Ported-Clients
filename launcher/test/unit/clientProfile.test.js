import { describe, expect, test } from "bun:test";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { readClientProfile, saveClientProfile } from "../../server/clientProfile.js";

async function tempRoot() {
  return fs.mkdtemp(path.join(os.tmpdir(), "oneclient-profile-"));
}

describe("client profile", () => {
  test("round-trips an offline identity and look", async () => {
    const root = await tempRoot();
    try {
      const saved = await saveClientProfile(root, {
        name: "  Passmoon ",
        uuid: "34AA89F3784833B7BB6194914513480A",
        skin: "custom",
        skinUrl: "https://mc-heads.net/skin/Notch",
        cape: "minecon2015",
        at: 1796607363247,
      });
      expect(saved).toMatchObject({
        name: "Passmoon",
        uuid: "34aa89f3-7848-33b7-bb61-94914513480a",
        skin: "custom",
        cape: "minecon2015",
      });
      const read = await readClientProfile(root);
      expect(read.skinUrl).toBe("https://mc-heads.net/skin/Notch");
      expect(read.at).toBe(1796607363247);
    } finally {
      await fs.rm(root, { recursive: true, force: true });
    }
  });

  test("keeps the look when a later launch has no cosmetics", async () => {
    const root = await tempRoot();
    try {
      await saveClientProfile(root, {
        name: "Passmoon",
        skin: "alex",
        cape: "minecon2015",
      });
      await saveClientProfile(root, { name: "Passmoon", uuid: "34aa89f3784833b7bb6194914513480a" });
      const read = await readClientProfile(root);
      expect(read.skin).toBe("alex");
      expect(read.cape).toBe("minecon2015");
      expect(read.uuid).toBe("34aa89f3-7848-33b7-bb61-94914513480a");
    } finally {
      await fs.rm(root, { recursive: true, force: true });
    }
  });

  test("rejects names it cannot adopt and unsafe skin URLs", async () => {
    const root = await tempRoot();
    try {
      expect(await saveClientProfile(root, { name: "   " })).toBeNull();
      expect(await readClientProfile(root)).toBeNull();
      await saveClientProfile(root, {
        name: "Player",
        skin: "custom",
        skinUrl: "javascript:alert(1)",
        cape: "bad cape!",
      });
      const read = await readClientProfile(root);
      expect(read.skin).toBe("custom");
      expect(read.skinUrl).toBeUndefined();
      expect(read.cape).toBe("none");
    } finally {
      await fs.rm(root, { recursive: true, force: true });
    }
  });
});
