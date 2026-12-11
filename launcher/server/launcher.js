/**
 * Process half of the port. Spawning a JVM is the one thing no browser can do,
 * so the bridge owns it and streams the game's stdout/stderr back over SSE.
 */
import fs from "node:fs/promises";
import path from "node:path";

export async function spawnPathFor(javaPath) {
  if (process.platform !== "win32" || !javaPath.toLowerCase().endsWith("java.exe")) {
    return javaPath;
  }
  // The launcher uses javaw so a console window does not flash open; the game's
  // log4j output still reaches our pipes.
  const javaw = path.join(path.dirname(javaPath), "java.exe".replace("java.exe", "javaw.exe"));
  try {
    await fs.access(javaw);
    return javaw;
  } catch {
    return javaPath;
  }
}

/** Hide the session token from anything we log or show. */
export function redactArgs(args) {
  const out = [];
  for (let i = 0; i < args.length; i += 1) {
    if (args[i] === "--accessToken") {
      out.push(args[i], "***");
      i += 1;
      continue;
    }
    out.push(args[i]);
  }
  return out;
}

function levelOf(line) {
  if (/\b(ERROR|SEVERE|FATAL|Exception)\b/.test(line)) return "error";
  if (/\bWARN(ING)?\b/.test(line)) return "warn";
  return "info";
}

/**
 * Run the game and feed lines to `onLine`. Returns a handle with `kill()` and a
 * `done` promise resolving to the exit code.
 */
export function spawnGame({ args, cwd, onLine, onExit, env }) {
  const proc = Bun.spawn(args, {
    cwd,
    env: env ?? process.env,
    stdout: "pipe",
    stderr: "pipe",
    windowsHide: false,
  });

  const decoder = new TextDecoder();

  const pump = async (stream, fallbackLevel) => {
    let buffer = "";
    try {
      for await (const chunk of stream) {
        buffer += decoder.decode(chunk, { stream: true });
        let index;
        while ((index = buffer.indexOf("\n")) >= 0) {
          const raw = buffer.slice(0, index).replace(/\r$/, "");
          buffer = buffer.slice(index + 1);
          if (raw.length > 0) onLine?.(raw, fallbackLevel === "stderr" ? levelOf(raw) : levelOf(raw));
        }
      }
      if (buffer.trim().length > 0) onLine?.(buffer.trim(), levelOf(buffer));
    } catch {
      // The stream closes when the process dies; nothing useful to report.
    }
  };

  const done = Promise.all([pump(proc.stdout, "stdout"), pump(proc.stderr, "stderr")])
    .then(() => proc.exited)
    .then((code) => {
      onExit?.(code);
      return code;
    });

  return {
    kill() {
      try {
        proc.kill();
      } catch {
        // Already gone.
      }
    },
    done,
  };
}
