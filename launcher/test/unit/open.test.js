import { describe, expect, test } from "bun:test";
import { browserUrl, openClient, openerCommand } from "../../server/open.js";

describe("browser URL", () => {
  test("a wildcard bind still gives the browser a loopback address", () => {
    expect(browserUrl("0.0.0.0", 5177)).toBe("http://127.0.0.1:5177/#/home");
    expect(browserUrl("::", 5177)).toBe("http://127.0.0.1:5177/#/home");
    expect(browserUrl("", 5177)).toBe("http://127.0.0.1:5177/#/home");
  });

  test("keeps a real host, the port and any path", () => {
    expect(browserUrl("127.0.0.1", 5199)).toBe("http://127.0.0.1:5199/#/home");
    expect(browserUrl("192.168.1.5", 80, "/")).toBe("http://192.168.1.5:80/");
  });

  test("brackets an IPv6 literal so it is a valid authority", () => {
    expect(browserUrl("::1", 5177)).toBe("http://[::1]:5177/#/home");
    expect(browserUrl("[::1]", 5177)).toBe("http://[::1]:5177/#/home");
  });
});

describe("opener command", () => {
  test("windows goes through start with an empty window title", () => {
    expect(openerCommand("win32", "http://127.0.0.1:5177")).toEqual([
      "cmd",
      "/c",
      "start",
      "",
      "http://127.0.0.1:5177",
    ]);
  });

  test("macOS and linux use their own opener", () => {
    expect(openerCommand("darwin", "u")).toEqual(["open", "u"]);
    expect(openerCommand("linux", "u")).toEqual(["xdg-open", "u"]);
  });
});

function fakeSpawn({ exitCode = 0, throws = false } = {}) {
  const calls = [];
  const spawn = (command, options) => {
    calls.push({ command, options });
    if (throws) throw new Error("launcher missing");
    return { unref() {}, exited: Promise.resolve(exitCode) };
  };
  return { spawn, calls };
}

describe("openClient", () => {
  test("starts the launcher detached and says it is opening the client", () => {
    const lines = [];
    const { spawn, calls } = fakeSpawn();
    const started = openClient("http://127.0.0.1:5177/#/home", {
      platform: "win32",
      spawn,
      log: (line) => lines.push(line),
    });

    expect(started).toBe(true);
    expect(calls[0].command[0]).toBe("cmd");
    expect(calls[0].options.stdio).toEqual(["ignore", "ignore", "ignore"]);
    expect(lines[0]).toContain("opening http://127.0.0.1:5177/#/home");
  });

  test("a launcher that cannot start falls back to printing the URL", () => {
    const lines = [];
    const { spawn } = fakeSpawn({ throws: true });
    const started = openClient("http://127.0.0.1:5177", {
      platform: "linux",
      spawn,
      log: (line) => lines.push(line),
    });

    expect(started).toBe(false);
    expect(lines.at(-1)).toContain("visit http://127.0.0.1:5177");
  });

  test("a launcher that exits non-zero reports the URL instead of claiming success", async () => {
    const lines = [];
    const { spawn } = fakeSpawn({ exitCode: 1 });
    openClient("http://127.0.0.1:5177", { platform: "linux", spawn, log: (line) => lines.push(line) });
    await new Promise((resolve) => setTimeout(resolve, 5));

    expect(lines.at(-1)).toContain("visit http://127.0.0.1:5177");
  });
});
