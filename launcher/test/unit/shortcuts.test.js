import { describe, expect, test } from "bun:test";
import { isMenuShortcut, isTypingTarget } from "../../web/src/lib/shortcuts.ts";

describe("client menu shortcut", () => {
  test("accepts the right Shift key", () => {
    expect(isMenuShortcut({ code: "ShiftRight", key: "Shift" })).toBe(true);
  });

  test("accepts a keyboard that only reports the right location", () => {
    expect(isMenuShortcut({ key: "Shift", location: 2 })).toBe(true);
  });

  test("leaves the left Shift and modified shifts to the browser", () => {
    expect(isMenuShortcut({ code: "ShiftLeft", key: "Shift", location: 1 })).toBe(false);
    expect(isMenuShortcut({ code: "ShiftRight", key: "Shift", ctrlKey: true })).toBe(false);
    expect(isMenuShortcut({ code: "ShiftRight", key: "Shift", altKey: true })).toBe(false);
    expect(isMenuShortcut({ code: "ShiftRight", key: "Shift", repeat: true })).toBe(false);
  });

  test("recognises where a shortcut would be typing", () => {
    expect(isTypingTarget({ tagName: "INPUT" })).toBe(true);
    expect(isTypingTarget({ tagName: "TEXTAREA" })).toBe(true);
    expect(isTypingTarget({ tagName: "SELECT" })).toBe(true);
    expect(isTypingTarget({ tagName: "DIV", isContentEditable: true })).toBe(true);
    expect(isTypingTarget({ tagName: "BUTTON" })).toBe(false);
    expect(isTypingTarget(null)).toBe(false);
  });
});
