import { describe, expect, test } from "bun:test";
import { hashPassword, passwordStrength, verifyPassword } from "../../web/src/lib/passwords.ts";

describe("offline passwords", () => {
  test("rates length and character variety", () => {
    expect(passwordStrength("short").level).toBe("easy");
    expect(passwordStrength("password").level).toBe("easy");
    expect(passwordStrength("Password12").level).toBe("middle");
    expect(passwordStrength("Password123!").level).toBe("hard");
  });

  test("labels the three levels", () => {
    expect(passwordStrength("abc").label).toBe("Easy to guess");
    expect(passwordStrength("Password12").label).toBe("Middle");
    expect(passwordStrength("Password123!").label).toBe("Hard to guess");
  });

  test("verifies only the matching password", async () => {
    const { hash, salt } = await hashPassword("CorrectHorse1!");
    expect(await verifyPassword("CorrectHorse1!", salt, hash)).toBe(true);
    expect(await verifyPassword("CorrectHorse1", salt, hash)).toBe(false);
    expect(await verifyPassword("", salt, hash)).toBe(false);
  });

  test("salts every hash", async () => {
    const first = await hashPassword("same password");
    const second = await hashPassword("same password");
    expect(first.salt).not.toBe(second.salt);
    expect(first.hash).not.toBe(second.hash);
  });
});
