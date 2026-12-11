import path from "node:path";

/** Accept enabled and disabled mod jars, but nothing that escapes the mods folder. */
export function safeModName(name) {
  const base = path.basename(String(name ?? "").replaceAll("\\", "/"));
  // Disabled mods are still jars on disk (`name.jar.disabled`); removing one
  // must work after Enable/Disable has been used.
  if (!base || base !== String(name) || !/\.jar(?:\.disabled)?$/i.test(base)) {
    throw new Error("Only mod jars can be managed.");
  }
  if (base.startsWith(".")) throw new Error("That file name is not allowed.");
  return base.slice(0, 180);
}
