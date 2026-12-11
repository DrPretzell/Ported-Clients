import { describe, expect, test } from "bun:test";
import { safeModName } from "../../server/modName.js";

describe("mod file names", () => {
  test("accepts enabled and disabled jars", () => {
    expect(safeModName("sodium.jar")).toBe("sodium.jar");
    expect(safeModName("sodium.jar.disabled")).toBe("sodium.jar.disabled");
  });

  test("rejects paths and non-jars", () => {
    expect(() => safeModName("../evil.jar")).toThrow();
    expect(() => safeModName("C:\\mods\\evil.jar")).toThrow();
    expect(() => safeModName("notes.txt")).toThrow();
    expect(() => safeModName(".hidden.jar")).toThrow();
    expect(() => safeModName("")).toThrow();
  });
});
