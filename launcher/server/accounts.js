/**
 * Persistence for Microsoft sessions.
 *
 * The access token is what the JVM needs, so it has to survive a bridge restart
 * or every restart would send the user back to the device-code page. The file is
 * per-user, written with mode 0600, and never leaves this machine. Offline
 * accounts are not stored here: they only exist in the browser.
 */
import fs from "node:fs/promises";
import path from "node:path";

export async function loadAccounts(file) {
  let raw;
  try {
    raw = await fs.readFile(file, "utf8");
  } catch {
    return new Map();
  }

  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return new Map();
  }

  const sessions = new Map();
  for (const entry of Array.isArray(parsed) ? parsed : []) {
    if (!entry || typeof entry.id !== "string") continue;
    if (!entry.username || !entry.accessToken) continue;
    if (!Number.isFinite(entry.expiresAt) || entry.expiresAt <= Date.now()) continue;
    sessions.set(entry.id, {
      accessToken: entry.accessToken,
      username: entry.username,
      uuid: entry.uuid,
      xuid: entry.xuid ?? "0",
      userType: "msa",
      owns: Boolean(entry.owns),
      expiresAt: entry.expiresAt,
      steps: Array.isArray(entry.steps) ? entry.steps : [],
    });
  }
  return sessions;
}

export async function saveAccounts(file, sessions) {
  await fs.mkdir(path.dirname(file), { recursive: true });
  const list = [...sessions.entries()].map(([id, session]) => ({
    id,
    accessToken: session.accessToken,
    username: session.username,
    uuid: session.uuid,
    xuid: session.xuid ?? "0",
    owns: Boolean(session.owns),
    expiresAt: session.expiresAt,
    steps: session.steps ?? [],
  }));
  const temp = `${file}.${process.pid}.tmp`;
  await fs.writeFile(temp, JSON.stringify(list, null, 2), { mode: 0o600 });
  await fs.rename(temp, file);
  // rename keeps the mode on POSIX; Windows ignores it but the file is still
  // inside the user's own profile.
  await fs.chmod(file, 0o600).catch(() => {});
}
