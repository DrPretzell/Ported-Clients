import { describe, expect, test } from "bun:test";
import { resolveVersionArt } from "../../web/src/lib/versionArt.ts";

const arts = {
  "26.1.2": "/art/exact-26.1.2.webp",
  "26.1": "/art/Tiny_Takeover.webp",
  "26": "/art/major-26.webp",
  "1.21.6": "/art/Chase_the_Skies_1.21.6.webp",
  "1.21": "/art/Tricky_Trials.webp",
  default: "/art/dirt_background.webp",
};

describe("version key art", () => {
  test("uses the exact patch when the manifest has it", () => {
    expect(resolveVersionArt(arts, "26.1.2")).toBe("/art/exact-26.1.2.webp");
    expect(resolveVersionArt(arts, "1.21.6")).toBe("/art/Chase_the_Skies_1.21.6.webp");
  });

  test("falls back to the major.minor art for a 26.1.x instance", () => {
    expect(resolveVersionArt(arts, "26.1.3")).toBe("/art/Tiny_Takeover.webp");
  });

  test("keeps a pre-release on its numeric patch art", () => {
    expect(resolveVersionArt(arts, "1.21.6-pre1")).toBe("/art/Chase_the_Skies_1.21.6.webp");
    expect(resolveVersionArt(arts, "1.21.2")).toBe("/art/Tricky_Trials.webp");
  });

  test("tries a bare major before the default", () => {
    expect(resolveVersionArt(arts, "26.2.1")).toBe("/art/major-26.webp");
  });

  test("falls all the way back to dirt and then null", () => {
    expect(resolveVersionArt(arts, "1.20.5")).toBe("/art/dirt_background.webp");
    expect(resolveVersionArt({}, "1.20.5")).toBeNull();
  });
});
