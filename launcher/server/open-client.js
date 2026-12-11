#!/usr/bin/env bun
/**
 * `bun run open`: show the client in the browser.
 *
 * Safe to run again while OneClient is already up — re-running must not rebuild
 * over the bundle a live tab is serving, and must not try to bind the port a
 * second time. So: if the bridge already answers as OneClient, just open it; if
 * something else owns the port, say so; otherwise build once and start the
 * bridge, which opens the browser itself.
 */
import { browserUrl, openClient } from "./open.js";

const PORT = Number(process.env.PORT) || 5177;
const HOST = process.env.HOST || "127.0.0.1";
const url = browserUrl(HOST, PORT);

/** @returns {Promise<"oneclient"|"taken"|"free">} */
async function probe() {
  try {
    const response = await fetch(browserUrl(HOST, PORT, "/api/health"), {
      signal: AbortSignal.timeout(1500),
    });
    if (response.ok) {
      const health = await response.json().catch(() => null);
      if (health?.name === "OneClient") return "oneclient";
    }
    return "taken";
  } catch {
    // Nothing accepted the connection, so the port is ours to start on.
    return "free";
  }
}

const state = await probe();

if (state === "oneclient") {
  console.log(`\n  OneClient is already running at ${url}\n`);
  openClient(url);
} else if (state === "taken") {
  console.error(
    `\n  Port ${PORT} is used by something that is not OneClient.` +
      `\n  Stop it, or start the client elsewhere: PORT=5188 bun run open\n`,
  );
  process.exit(1);
} else {
  const build = Bun.spawn(["bun", "run", "build"], { stdio: ["inherit", "inherit", "inherit"] });
  if ((await build.exited) !== 0) {
    console.error("The client did not build; fix the build errors above and try again.");
    process.exit(1);
  }
  process.env.ONECLIENT_OPEN = "1";
  await import("./bridge.js");
}
