import { describe, expect, test } from "bun:test";
import { minecraftGameVersion } from "../../server/gameVersion.js";

describe("Minecraft game version", () => {
  test("strips the Fabric build from an inferred instance id", () => {
    expect(minecraftGameVersion("1.21.6-fabric0.20.1")).toBe("1.21.6");
    expect(minecraftGameVersion("26.1.2-fabric0.19.3")).toBe("26.1.2");
  });

  test("keeps a pre-release suffix", () => {
    expect(minecraftGameVersion("1.21.6-pre1")).toBe("1.21.6-pre1");
  });

  test("leaves a plain version alone", () => {
    expect(minecraftGameVersion("1.20.5")).toBe("1.20.5");
    expect(minecraftGameVersion(undefined)).toBe("");
  });
});
