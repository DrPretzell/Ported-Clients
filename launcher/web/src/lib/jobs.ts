/**
 * Install/launch job feeds.
 *
 * The SSE connection lives at module level, so switching tabs or pages does not
 * lose the console, and returning to an instance re-attaches to its last job.
 */
import { useSyncExternalStore } from "react";
import type { JobFeed, JobLog, Progress } from "./types";

const feeds = new Map<string, JobFeed>();
const streams = new Map<string, EventSource>();
const listeners = new Set<() => void>();

const MAX_LINES = 800;

export function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function emit() {
  for (const listener of listeners) listener();
}

function update(id: string, patch: Partial<JobFeed>) {
  const current = feeds.get(id);
  if (!current) return;
  feeds.set(id, { ...current, ...patch });
  emit();
}

export function attachJob(id: string, kind = "job") {
  if (feeds.has(id) && streams.has(id)) return;
  if (!feeds.has(id)) {
    feeds.set(id, {
      id,
      kind,
      status: "running",
      phase: "Starting",
      message: "",
      lines: [],
      progress: null,
      lastSeq: 0,
    });
    emit();
  }
  if (streams.has(id)) return;

  const stream = new EventSource(`/api/jobs/${encodeURIComponent(id)}/events`);
  streams.set(id, stream);

  let connectTimer: ReturnType<typeof setTimeout> | null = null;
  const stop = () => {
    if (connectTimer) {
      clearTimeout(connectTimer);
      connectTimer = null;
    }
    stream.close();
    streams.delete(id);
  };
  const fail = (message: string) => {
    update(id, { status: "error", message, phase: "Interrupted" });
    stop();
    for (const [instanceId, jobId] of lastJobs) {
      if (jobId === id) lastJobs.delete(instanceId);
    }
    persistLastJobs();
  };

  // A job id remembered before a bridge restart has no stream and never sends
  // hello. Without this fallback its feed would stay "running" forever and
  // keep Play and Install disabled.
  connectTimer = setTimeout(() => {
    const feed = feeds.get(id);
    if (feed?.status === "running" && !feed.lastSeq) {
      fail("The bridge no longer has this job. It was restarted; press Play or Install again.");
    }
  }, 8000);

  stream.onmessage = (event) => {
    if (connectTimer) {
      clearTimeout(connectTimer);
      connectTimer = null;
    }
    let payload: Record<string, unknown>;
    try {
      payload = JSON.parse(event.data) as Record<string, unknown>;
    } catch {
      return;
    }
    const current = feeds.get(id);
    if (!current) return;
    const seq = Number(payload.seq ?? 0);
    if (seq && seq <= current.lastSeq) return;
    const next: Partial<JobFeed> = { lastSeq: seq || current.lastSeq };

    if (payload.type === "log") {
      const line: JobLog = {
        seq: seq || current.lines.length,
        level: String(payload.level ?? "info"),
        line: String(payload.line ?? ""),
      };
      next.lines = [...current.lines, line].slice(-MAX_LINES);
    } else if (payload.type === "phase") {
      next.phase = String(payload.message ?? payload.phase ?? "");
    } else if (payload.type === "progress") {
      next.progress = (payload.progress ?? null) as Progress | null;
    } else if (payload.type === "status") {
      const value = String(payload.status ?? "");
      next.status = value === "done" || value === "error" || value === "cancelled" ? value : "running";
      next.message = String(payload.message ?? "");
    } else if (payload.type === "hello") {
      const value = String(payload.status ?? "running");
      next.status = value === "done" || value === "error" || value === "cancelled" ? value : "running";
    }

    feeds.set(id, { ...current, ...next });
    emit();

    if (next.status && next.status !== "running") {
      stop();
    }
  };

  stream.onerror = () => {
    const feed = feeds.get(id);
    if (!feed) return;
    if (feed.status !== "running") {
      stop();
      return;
    }
    // A bridge restart drops the job registry, so a remembered job URL returns
    // 404 forever. EventSource reports that as CLOSED; leaving the feed
    // "running" would disable Play and Install on the instance permanently.
    if (stream.readyState === EventSource.CLOSED) {
      fail("The bridge no longer has this job. It was restarted; press Play or Install again.");
    }
  };
}

export function useJobFeed(id: string | null | undefined): JobFeed | null {
  return useSyncExternalStore(
    subscribe,
    () => (id ? (feeds.get(id) ?? null) : null),
    () => (id ? (feeds.get(id) ?? null) : null),
  );
}

/**
 * Waits for a job to stop running. Installing a mod into a vanilla instance
 * needs the loader files on disk first, so the mod install has to wait for the
 * instance install instead of racing it.
 */
export async function waitForJob(id: string, timeoutMs = 300_000) {
  const started = Date.now();
  for (;;) {
    try {
      const response = await fetch(`/api/jobs/${encodeURIComponent(id)}`, { cache: "no-store" });
      if (response.ok) {
        const state = (await response.json()) as { status?: string; message?: string };
        if (state.status && state.status !== "running") return state;
      }
    } catch {
      // A single dropped poll is not a failure; try again until the timeout.
    }
    if (Date.now() - started > timeoutMs) throw new Error("Timed out waiting for the install to finish.");
    await new Promise((resolve) => setTimeout(resolve, 600));
  }
}

export async function stopJob(id: string) {
  await fetch(`/api/jobs/${encodeURIComponent(id)}/stop`, { method: "POST" }).catch(() => {});
}

export function clearJobLog(id: string) {
  update(id, { lines: [] });
}

// Kept in localStorage so a reload re-attaches instead of starting a second
// install for the same files.
const LAST_JOBS_KEY = "oneclient.jobs.v1";

function readLastJobs(): Array<[string, string]> {
  try {
    const raw = localStorage.getItem(LAST_JOBS_KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    return parsed && typeof parsed === "object"
      ? Object.entries(parsed).filter((entry): entry is [string, string] => typeof entry[1] === "string")
      : [];
  } catch {
    return [];
  }
}

const lastJobs = new Map<string, string>(readLastJobs());

function persistLastJobs() {
  try {
    localStorage.setItem(LAST_JOBS_KEY, JSON.stringify(Object.fromEntries(lastJobs)));
  } catch {
    // Storage is optional.
  }
}

export function rememberJob(instanceId: string, jobId: string) {
  lastJobs.set(instanceId, jobId);
  persistLastJobs();
  attachJob(jobId);
}

export function lastJobFor(instanceId: string): string | undefined {
  return lastJobs.get(instanceId);
}

export function forgetJob(instanceId: string) {
  lastJobs.delete(instanceId);
  persistLastJobs();
}
