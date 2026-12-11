import { describe, expect, test } from "bun:test";

import { pickJava } from "../../server/java.js";

const java = (major) => ({ path: `java-${major}`, major, arch: "amd64", raw: "" });

describe("Java runtime selection", () => {
  test("uses the exact major a version declares", () => {
    const runtimes = [java(25), java(21)];
    expect(pickJava(runtimes, 21)?.major).toBe(21);
    expect(pickJava(runtimes, 25)?.major).toBe(25);
  });

  test("does not run legacy versions on a newer Java", () => {
    expect(pickJava([java(25), java(21)], 8)).toBeNull();
    expect(pickJava([java(8), java(21)], 8)?.major).toBe(8);
  });

  test("returns null when the exact runtime is absent so it can be installed", () => {
    expect(pickJava([java(21)], 25)).toBeNull();
    expect(pickJava([], 21)).toBeNull();
  });
});
