import { describe, expect, test } from "bun:test";
import { explainRules, ruleMatches, rulesAllow } from "../../src/rules.js";
import { getPlatform, ruleEnv } from "../../src/platform.js";

const windows = getPlatform("windows-x64");
const osxArm = getPlatform("osx-arm64");
const linuxArm = getPlatform("linux-arm64");
const win32 = getPlatform("windows-x86");

describe("rule evaluation (port of rules.rs)", () => {
  test("no rules means the element applies", () => {
    expect(rulesAllow([], ruleEnv(windows))).toBe(true);
    expect(rulesAllow(undefined, ruleEnv(windows))).toBe(true);
  });

  test("an allow rule for another OS excludes the element", () => {
    const rules = [{ action: "allow", os: { name: "osx" } }];
    expect(rulesAllow(rules, ruleEnv(windows))).toBe(false);
    expect(rulesAllow(rules, ruleEnv(osxArm))).toBe(true);
  });

  test("a disallow rule only excludes its own OS", () => {
    const rules = [{ action: "disallow", os: { name: "osx" } }];
    expect(rulesAllow(rules, ruleEnv(windows))).toBe(true);
    expect(rulesAllow(rules, ruleEnv(osxArm))).toBe(false);
  });

  test("arch x86 selects a 32-bit runtime only", () => {
    const rules = [{ action: "allow", os: { arch: "x86" } }];
    expect(rulesAllow(rules, ruleEnv(windows))).toBe(false);
    expect(rulesAllow(rules, ruleEnv(win32))).toBe(true);
  });

  test("composite OS names match OS and architecture together", () => {
    const rules = [{ action: "allow", os: { name: "linux-arm64" } }];
    expect(rulesAllow(rules, ruleEnv(linuxArm))).toBe(true);
    expect(rulesAllow(rules, ruleEnv(getPlatform("linux-x64")))).toBe(false);
  });

  test("features gate arguments the way the game expects", () => {
    const rules = [{ action: "allow", features: { has_custom_resolution: true } }];
    expect(rulesAllow(rules, ruleEnv(windows, { has_custom_resolution: false }))).toBe(false);
    expect(rulesAllow(rules, ruleEnv(windows, { has_custom_resolution: true }))).toBe(true);
  });

  test("a demoted rule only matches when every feature agrees", () => {
    const rule = { action: "allow", features: { is_demo_user: true, has_custom_resolution: true } };
    expect(ruleMatches(rule, ruleEnv(windows, { is_demo_user: true }))).toBe(false);
    expect(ruleMatches(rule, ruleEnv(windows, { is_demo_user: true, has_custom_resolution: true }))).toBe(true);
  });

  test("the last matching rule decides", () => {
    const rules = [
      { action: "allow" },
      { action: "disallow", os: { name: "windows" } },
    ];
    expect(rulesAllow(rules, ruleEnv(windows))).toBe(false);
    expect(rulesAllow(rules, ruleEnv(osxArm))).toBe(true);
  });

  test("the explanation tracks each rule", () => {
    const rules = [{ action: "allow", os: { name: "osx" } }];
    expect(explainRules(rules, ruleEnv(windows))[0].matched).toBe(false);
    expect(explainRules(rules, ruleEnv(osxArm))[0].allowedAfter).toBe(true);
  });
});
