import { describe, expect, test } from "bun:test";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { extractZip, readZip, readZipTextEntry, safeEntryName } from "../../server/zip.js";
import { makeZip } from "../helpers/zip.js";

describe("zip reader", () => {
  test("reads stored entries", () => {
    const buffer = makeZip({ "index.html": "<h1>pretzel</h1>", "js/game.js": "console.log(1)" });
    const entries = readZip(buffer);
    expect(entries.map((entry) => entry.name)).toEqual(["index.html", "js/game.js"]);
    expect(entries[1].data.toString()).toBe("console.log(1)");
  });

  test("rejects traversal", () => {
    expect(() => safeEntryName("../evil.txt")).toThrow(/traversal/);
    expect(() => readZip(makeZip({ "../evil.txt": "x" }))).toThrow(/traversal/);
  });

  test("rejects absolute paths", () => {
    expect(() => safeEntryName("/etc/passwd")).toThrow(/absolute/);
    expect(() => safeEntryName("C:/Windows/system32")).toThrow(/absolute Windows/);
  });

  test("extracts into a folder and strips a prefix", async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "pretzel-zip-"));
    try {
      const zip = makeZip({
        "build/index.html": "<h1>nested</h1>",
        "build/js/game.js": "x",
      });
      const result = await extractZip(zip, dir, "build");
      expect(result.written).toBe(2);
      expect(await fs.readFile(path.join(dir, "index.html"), "utf8")).toBe("<h1>nested</h1>");
      expect(await fs.readFile(path.join(dir, "js", "game.js"), "utf8")).toBe("x");
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  test("refuses a non-zip buffer", () => {
    expect(() => readZip(Buffer.from("not a zip at all, just text"))).toThrow(/not a zip/);
  });

  test("reads one text entry without unpacking the rest", () => {
    const buffer = makeZip({
      "fabric.mod.json": '{"id":"sodium","version":"0.6.9"}',
      "assets/terrain.bin": "x".repeat(4096),
    });
    expect(readZipTextEntry(buffer, "fabric.mod.json")).toBe('{"id":"sodium","version":"0.6.9"}');
  });

  test("returns null for a missing entry or a non-zip buffer", () => {
    const buffer = makeZip({ "a.txt": "a" });
    expect(readZipTextEntry(buffer, "b.txt")).toBeNull();
    expect(readZipTextEntry(Buffer.from("not a zip at all"), "a.txt")).toBeNull();
  });
});
