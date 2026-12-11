import { describe, expect, test } from "bun:test";
import { cleanVersionLabel, gameVersionId, versionLabel } from "../../web/src/lib/versionLabel.ts";

describe("Home version labels", () => {
  test("does not duplicate Fabric on a generated instance", () => {
    expect(versionLabel("Minecraft 1.20.5 Fabric", "1.20.5")).toBe("1.20.5");
    expect(versionLabel("Minecraft 26.1.2 Fabric 0.20.1", "26.1.2")).toBe("26.1.2");
  });

  test("cleans a raw loader version id", () => {
    expect(cleanVersionLabel("1.21.6-fabric0.20.1")).toBe("1.21.6");
  });

  test("keeps a name the player chose", () => {
    expect(versionLabel("My Vanilla World", "1.20.1")).toBe("My Vanilla World");
  });

  test("recovers the game version from a discovered loader id", () => {
    expect(gameVersionId("1.21.6-fabric0.20.1")).toBe("1.21.6");
    expect(gameVersionId("26.1.2-quilt0.27.0")).toBe("26.1.2");
  });

  test("leaves a plain version or pre-release alone", () => {
    expect(gameVersionId("1.21.6")).toBe("1.21.6");
    expect(gameVersionId("1.21.6-pre1")).toBe("1.21.6-pre1");
  });
});
