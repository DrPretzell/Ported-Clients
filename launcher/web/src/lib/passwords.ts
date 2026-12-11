/**
 * Local password hashing for offline accounts.
 *
 * Offline accounts live in this browser, so their passwords must not be stored
 * in plain text. Registration salts the password and runs PBKDF2-SHA256; login
 * derives the hash again and compares it in constant time. This is local
 * protection, not a replacement for a server account.
 */
const ITERATIONS = 120_000;
const KEY_BITS = 256;
const ENCODER = new TextEncoder();

export type PasswordLevel = "easy" | "middle" | "hard";

export interface PasswordStrength {
  level: PasswordLevel;
  label: string;
}

function hex(bytes: ArrayBuffer | Uint8Array): string {
  return Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function unhex(value: string): Uint8Array {
  const clean = value.replace(/[^0-9a-f]/gi, "").slice(0, 64);
  if (clean.length % 2 !== 0) throw new Error("Invalid password salt.");
  const bytes = new Uint8Array(clean.length / 2);
  for (let index = 0; index < bytes.length; index += 1) {
    bytes[index] = Number.parseInt(clean.slice(index * 2, index * 2 + 2), 16);
  }
  return bytes;
}

async function derive(password: string, salt: Uint8Array): Promise<string> {
  // Copy into a plain ArrayBuffer: Web Crypto does not accept a view whose
  // buffer might be shared.
  const saltBuffer = new ArrayBuffer(salt.byteLength);
  new Uint8Array(saltBuffer).set(salt);
  const key = await crypto.subtle.importKey("raw", ENCODER.encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", salt: saltBuffer, iterations: ITERATIONS, hash: "SHA-256" },
    key,
    KEY_BITS,
  );
  return hex(bits);
}

function equal(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let difference = 0;
  for (let index = 0; index < a.length; index += 1) {
    difference |= a.charCodeAt(index) ^ b.charCodeAt(index);
  }
  return difference === 0;
}

export async function hashPassword(password: string): Promise<{ hash: string; salt: string }> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  return { salt: hex(salt), hash: await derive(password, salt) };
}

export async function verifyPassword(password: string, salt: string, hash: string): Promise<boolean> {
  try {
    return equal(await derive(password, unhex(salt)), hash);
  } catch {
    return false;
  }
}

/**
 * "Easy", "Middle" or "Hard" to guess, from length and character variety.
 * A short password is easy even when it mixes cases and symbols.
 */
export function passwordStrength(password: string): PasswordStrength {
  const value = String(password ?? "");
  const classes =
    (/[a-z]/.test(value) ? 1 : 0) +
    (/[A-Z]/.test(value) ? 1 : 0) +
    (/[0-9]/.test(value) ? 1 : 0) +
    (/[^A-Za-z0-9]/.test(value) ? 1 : 0);

  if (value.length >= 12 && classes >= 3) return { level: "hard", label: "Hard to guess" };
  if (value.length >= 10 && classes >= 2) return { level: "middle", label: "Middle" };
  return { level: "easy", label: "Easy to guess" };
}
