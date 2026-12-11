/**
 * Opening the client in the default browser.
 *
 * `bun run open` and `bun server/bridge.js --open` use this. The server may bind
 * a wildcard address (HOST=0.0.0.0), which a browser cannot use, so the URL is
 * always derived from a loopback host.
 */

const WILDCARD_HOSTS = new Set(["", "0.0.0.0", "::", "[::]", "*"]);

export function browserUrl(host, port, path = "/#/home") {
  const target = WILDCARD_HOSTS.has(String(host ?? "")) ? "127.0.0.1" : String(host);
  // An IPv6 literal has to be bracketed to be a URL authority.
  const authority = target.includes(":") && !target.startsWith("[") ? `[${target}]` : target;
  return `http://${authority}:${port}${path}`;
}

/** The per-platform hand-off; kept pure so the call can be tested. */
export function openerCommand(platform, url) {
  if (platform === "win32") return ["cmd", "/c", "start", "", url];
  if (platform === "darwin") return ["open", url];
  return ["xdg-open", url];
}

/**
 * Hands the URL to the desktop and says what actually happened: a launcher can
 * fail long after spawn, so the log never claims the browser is showing it.
 * @returns {boolean} whether the launcher was started at all
 */
export function openClient(url, { platform = process.platform, spawn = Bun.spawn, log = console.log } = {}) {
  const fallback = () => log(`  Browser    could not open automatically; visit ${url}`);
  const command = openerCommand(platform, url);
  try {
    const child = spawn(command, { stdio: ["ignore", "ignore", "ignore"] });
    child.unref?.();
    log(`  Browser    opening ${url}`);
    if (child.exited) {
      child.exited.then((code) => {
        if (code !== 0) fallback();
      }, fallback);
    }
    return true;
  } catch {
    fallback();
    return false;
  }
}
