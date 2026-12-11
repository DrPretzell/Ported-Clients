import type {
  CheckResult,
  CommandPreview,
  EngineStatus,
  Health,
  Instance,
  LaunchRequest,
  ModFile,
  ModInstallResult,
  PlanRequest,
  PlanSummary,
} from "./types";

interface ApiInit {
  method?: string;
  body?: unknown;
  signal?: AbortSignal;
}

export async function bridgeRequest<T>(path: string, init: ApiInit = {}): Promise<T> {
  const response = await fetch(path, {
    method: init.method ?? (init.body ? "POST" : "GET"),
    headers: init.body ? { "Content-Type": "application/json" } : undefined,
    body: init.body ? JSON.stringify(init.body) : undefined,
    signal: init.signal,
    cache: "no-store",
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error((data as { error?: string }).error ?? `HTTP ${response.status}`);
  return data as T;
}

const api = bridgeRequest;

export const bridge = {
  health: () => api<Health>("/api/health"),
  /** Versions already installed on this computer, readable from any browser profile. */
  instances: () => api<{ instances: Instance[] }>("/api/instances"),
  plan: (request: PlanRequest) => api<{ plan: PlanSummary; check: CheckResult }>("/api/plan", { body: request }),
  check: (request: PlanRequest) => api<CheckResult>("/api/check", { body: request }),
  command: (request: LaunchRequest) => api<CommandPreview>("/api/command", { body: request }),
  install: (request: PlanRequest & { instanceId?: string }) =>
    api<{ jobId: string }>("/api/install", { body: request }),
  launch: (request: LaunchRequest) => api<{ jobId: string }>("/api/launch", { body: request }),
  stopJob: (jobId: string) => api<{ ok: boolean }>(`/api/jobs/${jobId}/stop`, { method: "POST" }),

  authDevice: () =>
    api<{
      flow: string;
      userCode: string;
      verificationUri: string;
      expiresIn: number;
      interval: number;
      message?: string;
    }>("/api/auth/device", { method: "POST" }),

  authPoll: (flow: string) =>
    api<{ pending?: boolean; session?: { id: string; username: string; uuid: string; expiresAt: number; owns: boolean } }>(
      "/api/auth/poll",
      { body: { flow } },
    ),

  signOut: (sessionId: string) => api<{ ok: boolean }>("/api/auth/signout", { body: { sessionId } }),

  engine: () => api<EngineStatus>("/api/web/engine"),
  engineRemove: () => api<EngineStatus>("/api/web/engine", { method: "DELETE" }),
  engineImport: (file: File, onProgress?: (fraction: number) => void) =>
    new Promise<EngineStatus>((resolve, reject) => {
      const request = new XMLHttpRequest();
      request.open("POST", "/api/web/engine");
      request.upload.addEventListener("progress", (event) => {
        if (event.lengthComputable) onProgress?.(event.loaded / event.total);
      });
      request.addEventListener("load", () => {
        let data: unknown = {};
        try {
          data = JSON.parse(request.responseText);
        } catch {
          data = {};
        }
        if (request.status >= 200 && request.status < 300) resolve(data as EngineStatus);
        else reject(new Error((data as { error?: string }).error ?? `Import failed (HTTP ${request.status})`));
      });
      request.addEventListener("error", () => reject(new Error("The bridge closed during the upload.")));
      const form = new FormData();
      form.append("file", file);
      request.send(form);
    }),

  mods: (instanceId: string) => api<{ mods: ModFile[] }>(`/api/instances/${encodeURIComponent(instanceId)}/mods`),
  uploadMod: (instanceId: string, file: File) => {
    const form = new FormData();
    form.append("file", file);
    return fetch(`/api/instances/${encodeURIComponent(instanceId)}/mods`, { method: "POST", body: form }).then(
      async (response) => {
        const data = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error((data as { error?: string }).error ?? `HTTP ${response.status}`);
        return data as { mods: ModFile[] };
      },
    );
  },
  removeMod: (instanceId: string, name: string) =>
    api<{ mods: ModFile[] }>(
      `/api/instances/${encodeURIComponent(instanceId)}/mods?name=${encodeURIComponent(name)}`,
      { method: "DELETE" },
    ),
  toggleMod: (instanceId: string, name: string) =>
    api<{ mods: ModFile[] }>(`/api/instances/${encodeURIComponent(instanceId)}/mods/toggle`, { body: { name } }),
  installModPack: (instanceId: string, gameVersion: string, loader = "fabric") =>
    api<{ mods: ModFile[]; installed: string[]; skipped: string[]; failed: string[] }>(
      `/api/instances/${encodeURIComponent(instanceId)}/mods/pack`,
      { body: { gameVersion, loader } },
    ),
  installMod: (instanceId: string, projectId: string, gameVersion: string, loader = "fabric") =>
    api<ModInstallResult>(`/api/instances/${encodeURIComponent(instanceId)}/mods/install`, {
      body: { projectId, gameVersion, loader },
    }),
};
