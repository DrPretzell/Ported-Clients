import { describe, expect, test } from "bun:test";

import { requiredJavaMajor } from "../../src/javaVersion.js";

describe("required Java major", () => {
  test("keeps the Java declared by the version manifest", () => {
    expect(requiredJavaMajor({ javaVersion: { majorVersion: 17 } }, "1.20.4")).toBe(17);
    expect(requiredJavaMajor({ javaVersion: { majorVersion: 21 } }, "1.20.5")).toBe(21);
  });

  test("maps the unsupported Java 16 declaration to Java 17", () => {
    expect(requiredJavaMajor({ javaVersion: { majorVersion: 16 } }, "1.17.1")).toBe(17);
  });

  test("uses Java 8 for legacy versions without metadata", () => {
    expect(requiredJavaMajor({}, "1.8.9")).toBe(8);
    expect(requiredJavaMajor({}, "1.12.2")).toBe(8);
    expect(requiredJavaMajor({}, "1.16.5")).toBe(8);
  });

  test("uses Java 17 for 1.17 through 1.20.4", () => {
    expect(requiredJavaMajor({}, "1.17.1")).toBe(17);
    expect(requiredJavaMajor({}, "1.18.2")).toBe(17);
    expect(requiredJavaMajor({}, "1.20.4")).toBe(17);
  });

  test("uses Java 21 from 1.20.5 and Java 25 for 26.x", () => {
    expect(requiredJavaMajor({}, "1.20.5")).toBe(21);
    expect(requiredJavaMajor({}, "1.20.5-fabric0.20.1")).toBe(21);
    expect(requiredJavaMajor({}, "1.21.1")).toBe(21);
    expect(requiredJavaMajor({}, "26.1.2")).toBe(25);
    expect(requiredJavaMajor({}, "26.3")).toBe(25);
  });
});
