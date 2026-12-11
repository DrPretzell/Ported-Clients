import { describe, expect, test } from "bun:test";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { loadAccounts, saveAccounts } from "../../server/accounts.js";

async function tempFile() {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "pretzel-accounts-"));
  return { dir, file: path.join(dir, "accounts.json") };
}

describe("account store", () => {
  test("round-trips a live session without losing the token", async () => {
    const { dir, file } = await tempFile();
    try {
      const sessions = new Map([
        [
          "session-1",
          {
            accessToken: "secret-token",
            username: "Steve",
            uuid: "uuid-1",
            xuid: "42",
            owns: true,
            expiresAt: Date.now() + 60_000,
            steps: [{ step: "Minecraft profile", ok: true }],
          },
        ],
      ]);

      await saveAccounts(file, sessions);
      const loaded = await loadAccounts(file);
      const session = loaded.get("session-1");

      expect(session?.username).toBe("Steve");
      expect(session?.accessToken).toBe("secret-token");
      expect(session?.owns).toBe(true);
      expect(session?.xuid).toBe("42");
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  test("drops expired sessions on load", async () => {
    const { dir, file } = await tempFile();
    try {
      const sessions = new Map([
        ["old", { accessToken: "a", username: "Old", uuid: "u", expiresAt: Date.now() - 1000 }],
        ["live", { accessToken: "b", username: "Live", uuid: "u2", expiresAt: Date.now() + 60_000 }],
      ]);
      await saveAccounts(file, sessions);
      const loaded = await loadAccounts(file);
      expect(loaded.has("old")).toBe(false);
      expect(loaded.has("live")).toBe(true);
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  test("missing or broken files load as empty", async () => {
    const { dir, file } = await tempFile();
    try {
      expect((await loadAccounts(file)).size).toBe(0);
      await fs.writeFile(file, "{ definitely not json");
      expect((await loadAccounts(file)).size).toBe(0);
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });
});
