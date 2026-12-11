import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { bridge } from "../lib/bridge";
import { useBridge } from "../lib/bridgeStore";
import { bytes, number, percent, relativeDate, shortDate } from "../lib/format";
import { takeFocusedInstance, takeLaunchRequest, takeNewInstanceRequest, type Route } from "../lib/hooks";
import { getManifest, loaderVersions, resolvePlan, versionInfo } from "../lib/meta";
import {
  attachJob,
  clearJobLog,
  lastJobFor,
  rememberJob,
  stopJob,
  useJobFeed,
} from "../lib/jobs";
import { useView } from "../lib/store";
import {
  createInstance,
  deleteInstance,
  planRequest,
  resolveActive,
  touchInstance,
  updateInstance,
} from "../lib/store";
import { cosmeticsFor } from "../lib/cosmetics";
import { versionLabel } from "../lib/versionLabel";
import { Icon } from "../components/Icons";
import { BrandMark } from "../components/Logo";
import { VersionBanner } from "../components/VersionBanner";
import {
  Button,
  Card,
  Chip,
  ConfirmDialog,
  CopyButton,
  EmptyState,
  Field,
  IconButton,
  Modal,
  Progress,
  Spinner,
  Stat,
  Toggle,
  toast,
} from "../components/ui";
import type {
  CheckResult,
  CommandPreview,
  Instance,
  JobFeed,
  LaunchRequest,
  Loader,
  Manifest,
  ModFile,
  PlanSummary,
  VersionEntry,
  VersionInfo,
} from "../lib/types";

const TABS = [
  { id: "overview", label: "Overview", icon: "home" },
  { id: "launch", label: "Launch", icon: "play" },
  { id: "files", label: "Files", icon: "folder" },
  { id: "console", label: "Console", icon: "terminal" },
  { id: "mods", label: "Mods", icon: "layer" },
] as const;

type TabId = (typeof TABS)[number]["id"];

function detectPlatformId(): string {
  const ua = navigator.userAgent;
  if (/Windows/i.test(ua)) return /ARM64/i.test(ua) ? "windows-arm64" : "windows-x64";
  if (/Macintosh|Mac OS X/i.test(ua)) return /arm64|aarch64/i.test(ua) ? "osx-arm64" : "osx-x64";
  if (/aarch64|arm64/i.test(ua)) return "linux-arm64";
  return "linux-x64";
}

function launchSettings(instance: Instance, settings: { javaPath: string }) {
  return {
    memoryMb: instance.memoryMb,
    width: instance.width ?? 854,
    height: instance.height ?? 480,
    fullscreen: Boolean(instance.fullscreen),
    jvmArgs: instance.jvmArgs ?? "",
    gameArgs: instance.gameArgs ?? "",
    javaPath: instance.javaPath || settings.javaPath || undefined,
  };
}

// ---------------------------------------------------------------------------
// new instance picker
// ---------------------------------------------------------------------------

function NewInstanceModal({
  open,
  onClose,
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  onCreated: (instance: Instance) => void;
}) {
  const view = useView();
  const { health } = useBridge();
  const [manifest, setManifest] = useState<Manifest | null>(null);
  const [loadingManifest, setLoadingManifest] = useState(false);
  const [manifestError, setManifestError] = useState("");
  const [filter, setFilter] = useState<"release" | "all" | "snapshot" | "old">("release");
  const [search, setSearch] = useState("");
  const [versionId, setVersionId] = useState("");
  const [loader, setLoader] = useState<Loader>("vanilla");
  const [loaderVersion, setLoaderVersion] = useState("");
  const [fabricVersions, setFabricVersions] = useState<{ version: string; stable: boolean }[]>([]);
  const [loadingFabric, setLoadingFabric] = useState(false);
  const [fabricError, setFabricError] = useState("");
  const [info, setInfo] = useState<VersionInfo | null>(null);
  const [name, setName] = useState("");
  const [nameTouched, setNameTouched] = useState(false);
  const [memoryMb, setMemoryMb] = useState(view.state.settings.defaultMemoryMb);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!open) return;
    setError("");
    setManifestError("");
    if (manifest) return;
    let cancelled = false;
    setLoadingManifest(true);
    getManifest()
      .then((next) => {
        if (cancelled) return;
        setManifest(next);
        const release = next.latest?.release ?? next.versions.find((entry) => entry.type === "release")?.id ?? next.versions[0]?.id ?? "";
        if (release) setVersionId((current) => current || release);
      })
      .catch((cause) => {
        if (!cancelled) setManifestError(cause instanceof Error ? cause.message : String(cause));
      })
      .finally(() => {
        if (!cancelled) setLoadingManifest(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, manifest]);

  useEffect(() => {
    if (!open) return;
    if (nameTouched) return;
    setName(versionId || "New instance");
  }, [open, versionId, loader, nameTouched]);

  useEffect(() => {
    if (!open || !versionId) {
      setInfo(null);
      return;
    }
    let cancelled = false;
    versionInfo(versionId)
      .then((next) => {
        if (!cancelled) setInfo(next);
      })
      .catch(() => {
        if (!cancelled) setInfo(null);
      });
    return () => {
      cancelled = true;
    };
  }, [open, versionId]);

  useEffect(() => {
    if (!open || !versionId || loader !== "fabric") {
      setFabricVersions([]);
      setLoaderVersion("");
      setFabricError("");
      return;
    }
    let cancelled = false;
    setLoadingFabric(true);
    setFabricError("");
    loaderVersions(versionId)
      .then((list) => {
        if (cancelled) return;
        setFabricVersions(list);
        setLoaderVersion((current) =>
          current && list.some((entry) => entry.version === current)
            ? current
            : (list.find((entry) => entry.stable)?.version ?? list[0]?.version ?? ""),
        );
      })
      .catch((cause) => {
        if (!cancelled) setFabricError(cause instanceof Error ? cause.message : String(cause));
      })
      .finally(() => {
        if (!cancelled) setLoadingFabric(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, versionId, loader]);

  const versions = useMemo(() => {
    const all = manifest?.versions ?? [];
    const wanted = (entry: VersionEntry) => {
      if (filter === "all") return true;
      if (filter === "release") return entry.type === "release";
      if (filter === "snapshot") return entry.type === "snapshot";
      return !["release", "snapshot"].includes(entry.type);
    };
    const query = search.trim().toLowerCase();
    return all.filter((entry) => wanted(entry) && (!query || entry.id.toLowerCase().includes(query))).slice(0, 140);
  }, [manifest, filter, search]);

  const required = info?.javaMajor ?? 8;
  const machineJava = health?.java?.[0]?.major;
  const hasRequiredJava = (health?.java ?? []).some((runtime) => runtime.major === required);
  const tooNew = Boolean(info && !hasRequiredJava);

  const create = () => {
    if (!versionId) {
      setError("Pick a version.");
      return;
    }
    if (loader === "fabric" && !loaderVersion) {
      setError(fabricError || "Pick a Fabric loader version.");
      return;
    }
    const instance = createInstance({
      name: name.trim() || versionId,
      versionId,
      loader,
      loaderVersion: loader === "fabric" ? loaderVersion : "",
      // The plan still needs the host platform for LWJGL files. The instance
      // UI shows this as Browser instead of asking the player to pick one.
      platformId: detectPlatformId(),
      memoryMb,
      width: 854,
      height: 480,
      fullscreen: false,
      jvmArgs: "",
      gameArgs: "",
      javaPath: "",
    });
    onCreated(instance);
    toast(`Created ${versionLabel(instance.name, instance.versionId)}`, "success");
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      wide
      title="New instance"
      subtitle="Any version Mojang publishes, with or without Fabric."
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" onClick={create} disabled={loadingManifest || !versionId}>
            {loadingManifest ? <Spinner /> : null}
            Create instance
          </Button>
        </>
      }
    >
      <div className="new-instance">
        <Field label="Name">
          <input
            className="input"
            value={name}
            onChange={(event) => {
              setName(event.target.value);
              setNameTouched(true);
            }}
          />
        </Field>

        <div className="new-instance-grid">
          <div className="picker">
            <div className="picker-head">
              <span className="field-label">Version</span>
              <div className="segmented segmented-sm">
                {(
                  [
                    ["release", "Releases"],
                    ["all", "All"],
                    ["snapshot", "Snapshots"],
                    ["old", "Old"],
                  ] as const
                ).map(([value, label]) => (
                  <button
                    key={value}
                    type="button"
                    className={filter === value ? "is-active" : ""}
                    onClick={() => setFilter(value)}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
            <div className="search-box">
              <Icon name="search" size={15} />
              <input
                className="input"
                placeholder="Search versions…"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
              />
            </div>
            <div className="version-list">
              {loadingManifest ? (
                <div className="signin-wait">
                  <Spinner /> <span>Loading Mojang's manifest…</span>
                </div>
              ) : manifestError ? (
                <p className="field-error">{manifestError}</p>
              ) : versions.length === 0 ? (
                <p className="muted small">No versions match that filter.</p>
              ) : (
                versions.map((version) => (
                  <button
                    key={version.id}
                    type="button"
                    className={`version-row ${version.id === versionId ? "is-active" : ""}`}
                    onClick={() => setVersionId(version.id)}
                  >
                    <span>{version.id}</span>
                    <span className="version-date">{shortDate(version.releaseTime)}</span>
                    {version.id === versionId ? <Icon name="check" size={14} /> : null}
                  </button>
                ))
              )}
            </div>
          </div>

          <div className="new-instance-side">
            <div className="field">
              <span className="field-label">Loader</span>
              <div className="segmented">
                <button type="button" className={loader === "vanilla" ? "is-active" : ""} onClick={() => setLoader("vanilla")}>
                  <Icon name="cube" size={15} /> Vanilla
                </button>
                <button type="button" className={loader === "fabric" ? "is-active" : ""} onClick={() => setLoader("fabric")}>
                  <Icon name="layer" size={15} /> Fabric
                </button>
              </div>
            </div>

            {loader === "fabric" ? (
              <Field
                label="Fabric loader"
                error={fabricError}
                hint={loadingFabric ? "Loading loader versions…" : "Stable releases are listed first."}
              >
                <select
                  className="input"
                  value={loaderVersion}
                  onChange={(event) => setLoaderVersion(event.target.value)}
                  disabled={loadingFabric || fabricVersions.length === 0}
                >
                  {fabricVersions.length === 0 ? <option value="">No loader versions</option> : null}
                  {fabricVersions.map((entry) => (
                    <option key={entry.version} value={entry.version}>
                      {entry.version} {entry.stable ? "· stable" : ""}
                    </option>
                  ))}
                </select>
              </Field>
            ) : null}

            <div className="range-block">
              <div className="range-row">
                <span className="field-label">Memory</span>
                <strong className="range-value">{(memoryMb / 1024).toFixed(1)} GB</strong>
              </div>
              <input
                className="range"
                type="range"
                min={1024}
                max={Math.min(16384, Math.max(2048, health?.host.ramMb ?? 8192))}
                step={512}
                value={memoryMb}
                onChange={(event) => setMemoryMb(Number(event.target.value))}
              />
            </div>

            <div className={`java-hint ${tooNew ? "is-warn" : ""}`}>
              <div className="java-hint-top">
                <Icon name="memory" size={15} />
                <strong>
                  {info
                    ? `Needs Java ${required}+`
                    : loadingManifest
                      ? "Checking Java requirement"
                      : "Java requirement unknown"}
                </strong>
              </div>
              <p>
                {machineJava
                  ? tooNew
                    ? `OneClient will install Java ${required} automatically for this version. Java ${machineJava} stays available for versions that use it.`
                    : `Java ${machineJava} is installed; this version uses Java ${required}+.`
                  : `OneClient will install Java ${required} automatically the first time this version launches.`}
              </p>
              {tooNew ? <span className="java-auto-note">Per-version Java · automatic</span> : null}
            </div>

            {error ? <p className="field-error">{error}</p> : null}
          </div>
        </div>
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// mods
// ---------------------------------------------------------------------------

function ModsPanel({ instanceId, versionId, online, loader }: { instanceId: string; versionId: string; online: boolean; loader: Loader }) {
  const [mods, setMods] = useState<ModFile[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    if (!online) return;
    setLoading(true);
    setError("");
    try {
      const result = await bridge.mods(instanceId);
      setMods(result.mods);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setLoading(false);
    }
  }, [instanceId, online]);

  useEffect(() => {
    load();
  }, [load]);

  const upload = async (file: File) => {
    setBusy(true);
    try {
      const result = await bridge.uploadMod(instanceId, file);
      setMods(result.mods);
      toast(`Added ${file.name}`, "success");
    } catch (cause) {
      toast(cause instanceof Error ? cause.message : "Could not add the mod", "error");
    } finally {
      setBusy(false);
    }
  };

  const remove = async (name: string) => {
    setBusy(true);
    try {
      const result = await bridge.removeMod(instanceId, name);
      setMods(result.mods);
      toast(`Removed ${name}`, "success");
    } catch (cause) {
      toast(cause instanceof Error ? cause.message : "Could not remove the mod", "error");
    } finally {
      setBusy(false);
    }
  };

  const toggle = async (name: string) => {
    setBusy(true);
    try {
      const result = await bridge.toggleMod(instanceId, name);
      setMods(result.mods);
      toast(`${name} ${name.endsWith(".disabled") ? "enabled" : "disabled"}`, "success");
    } catch (cause) {
      toast(cause instanceof Error ? cause.message : "Could not change the mod", "error");
    } finally {
      setBusy(false);
    }
  };

  const installPack = async () => {
    setBusy(true);
    try {
      const result = await bridge.installModPack(instanceId, versionId, loader);
      setMods(result.mods);
      const failed = result.failed.length ? `, ${result.failed.length} unavailable` : "";
      toast(`OneClient pack: ${result.installed.length} installed${failed}`, "success");
    } catch (cause) {
      toast(cause instanceof Error ? cause.message : "Could not install the OneClient pack", "error");
    } finally {
      setBusy(false);
    }
  };

  if (!online) {
    return (
      <Card title="Mods" subtitle="Mod files live in the instance folder.">
        <div className="notice">
          <Icon name="info" size={17} />
          <div>
            <strong>The bridge is offline</strong>
            <p>Mod management reads and writes the instance folder, which only the bridge can reach.</p>
          </div>
        </div>
      </Card>
    );
  }

  return (
    <>
      {loader !== "fabric" ? (
        <div className="notice is-warn">
          <Icon name="info" size={17} />
          <div>
            <strong>This instance is Vanilla</strong>
            <p>Jars in the mods folder are ignored until Fabric is enabled in the Overview tab.</p>
          </div>
        </div>
      ) : null}
      <Card
        title="Mods"
        subtitle="Jars in this instance's mods folder. Fabric loads them on launch."
        action={
        <div className="button-row">
          <input
            ref={input}
            type="file"
            accept=".jar"
            hidden
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = "";
              if (file) upload(file);
            }}
          />
          <Button
            variant="secondary"
            size="sm"
            icon={<Icon name="upload" size={14} />}
            onClick={() => input.current?.click()}
            disabled={busy}
          >
            Add .jar
          </Button>
          <Button
            variant="ghost"
            size="sm"
            icon={<Icon name="download" size={14} />}
            onClick={installPack}
            disabled={busy || loader !== "fabric"}
          >
            Pack
          </Button>
          <Button variant="ghost" size="sm" icon={<Icon name="refresh" size={14} />} onClick={load} disabled={loading}>
            Refresh
          </Button>
        </div>
      }
    >
      {error ? <p className="field-error">{error}</p> : null}
      {loading ? (
        <div className="signin-wait">
          <Spinner /> <span>Reading mods…</span>
        </div>
      ) : mods.length === 0 ? (
        <EmptyState icon="layer" title="No mods yet" body="Add Fabric mod jars here, or drop them in the folder yourself." />
      ) : (
        <ul className="mod-list">
          {mods.map((mod) => (
            <li key={mod.name}>
              <span className="mod-icon">
                <Icon name="layer" size={15} />
              </span>
              <div className="mod-text">
                <strong className="mono">{mod.name}</strong>
                <span className="muted small">
                  {bytes(mod.bytes)} · added {relativeDate(mod.at)}
                  {mod.disabled ? " · disabled" : ""}
                </span>
              </div>
              {mod.disabled ? <Chip tone="muted">disabled</Chip> : null}
              <Button variant="quiet" size="sm" onClick={() => toggle(mod.name)} disabled={busy}>
                {mod.disabled ? "Enable" : "Disable"}
              </Button>
              <Button variant="quiet" size="sm" icon={<Icon name="trash" size={14} />} onClick={() => remove(mod.name)} disabled={busy}>
                Remove
              </Button>
            </li>
          ))}
        </ul>
      )}
      <p className="fineprint">
        Fabric mods in a vanilla instance will not load. Browse installs required dependencies automatically; jars you
        add by hand need their own.
      </p>
    </Card>
    </>
  );
}

// ---------------------------------------------------------------------------
// job card
// ---------------------------------------------------------------------------

function jobLabel(feed: JobFeed | null): string {
  if (!feed) return "";
  if (feed.status === "cancelled") return "Cancelled";
  if (feed.status === "error") return "Failed";
  if (feed.status === "done") return "Done";
  return feed.phase || (feed.kind === "install" ? "Installing" : "Running");
}

function JobProgress({
  feed,
  plan,
  onStop,
}: {
  feed: JobFeed;
  plan: PlanSummary | null;
  onStop: () => void;
}) {
  const progress = feed.progress;
  const total = progress?.totalBytes ?? plan?.totals.all ?? 0;
  const done = progress?.doneBytes ?? 0;
  const value = feed.status === "done" ? 100 : percent(done, total);
  return (
    <div className="job-card">
      <div className="job-head">
        <div>
          <span className="eyebrow">{feed.kind === "install" ? "INSTALL" : "LAUNCH"}</span>
          <strong>{jobLabel(feed)}</strong>
        </div>
        <Chip tone={feed.status === "running" ? "gold" : feed.status === "done" ? "green" : "red"}>
          {feed.status === "running" ? "In progress" : feed.status}
        </Chip>
      </div>
      {feed.status === "running" ? (
        <>
          <Progress value={value} label={jobLabel(feed)} />
          <div className="job-meta">
            <span>
              {progress?.doneFiles !== undefined && progress?.totalFiles
                ? `${number(progress.doneFiles)} / ${number(progress.totalFiles)} files`
                : feed.message || "Working…"}
            </span>
            <span>{total ? `${bytes(done)} / ${bytes(total)}` : ""}</span>
          </div>
          {progress?.current ? <span className="mono small muted job-current">{progress.current}</span> : null}
          <div className="button-row">
            <Button variant="danger" size="sm" icon={<Icon name="stop" size={13} />} onClick={onStop}>
              Stop
            </Button>
            <Button variant="ghost" size="sm" onClick={() => clearJobLog(feed.id)}>
              Clear log
            </Button>
          </div>
        </>
      ) : (
        <p className="small muted">{feed.message || (feed.status === "done" ? "Finished." : "Stopped.")}</p>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// page
// ---------------------------------------------------------------------------

interface Loaded {
  plan: PlanSummary;
  check: CheckResult | null;
  local: boolean;
}

export function JavaEditionPage({ navigate }: { navigate: (route: Route) => void }) {
  const view = useView();
  const { health, status } = useBridge();
  const instances = view.state.instances;

  const [selectedId, setSelectedId] = useState<string | null>(() => takeFocusedInstance());
  const [autoLaunch, setAutoLaunch] = useState(() => takeLaunchRequest() !== null);
  const [newOpen, setNewOpen] = useState(false);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [loadingPlan, setLoadingPlan] = useState(false);
  const [planError, setPlanError] = useState("");
  const [planNonce, setPlanNonce] = useState(0);
  const [tab, setTab] = useState<TabId>("overview");
  const [jobId, setJobId] = useState<string | null>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [command, setCommand] = useState<CommandPreview | null>(null);
  const [commandError, setCommandError] = useState("");
  const [commandBusy, setCommandBusy] = useState(false);
  const [fileSearch, setFileSearch] = useState("");
  const [fabricBusy, setFabricBusy] = useState(false);
  const pendingLaunch = useRef(false);
  const playAfterCheck = useRef(false);
  const handled = useRef<string | null>(null);
  const consoleRef = useRef<HTMLDivElement>(null);

  const selected = instances.find((instance) => instance.id === selectedId) ?? instances[0] ?? null;
  const feed = useJobFeed(jobId);
  const account = resolveActive(view);

  useEffect(() => {
    if (takeNewInstanceRequest()) setNewOpen(true);
  }, []);

  useEffect(() => {
    if (instances.length === 0) {
      if (selectedId) setSelectedId(null);
      return;
    }
    if (!selectedId || !instances.some((instance) => instance.id === selectedId)) {
      setSelectedId(instances[0].id);
    }
  }, [instances, selectedId]);

  useEffect(() => {
    if (!selected) {
      setJobId(null);
      return;
    }
    const remembered = lastJobFor(selected.id) ?? null;
    if (remembered) attachJob(remembered);
    setJobId(remembered);
    setTab("overview");
    setCommand(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected?.id]);

  useEffect(() => {
    if (!selected) {
      setLoaded(null);
      return;
    }
    let cancelled = false;
    const request = planRequest(selected);
    // Never leave the previous instance's plan on screen while the new one
    // loads: it would show the old manifest, file count and Java requirement.
    setLoaded(null);
    setLoadingPlan(true);
    setPlanError("");
    (async () => {
      try {
        if (status === "online") {
          const result = await bridge.plan(request);
          if (!cancelled) setLoaded({ plan: result.plan, check: result.check, local: false });
        } else {
          const result = await resolvePlan(request);
          if (!cancelled) setLoaded({ plan: result.plan, check: null, local: true });
        }
      } catch (cause) {
        if (!cancelled) {
          setLoaded(null);
          setPlanError(cause instanceof Error ? cause.message : String(cause));
        }
      } finally {
        if (!cancelled) setLoadingPlan(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [
    selected?.id,
    selected?.versionId,
    selected?.loader,
    selected?.loaderVersion,
    selected?.platformId,
    status,
    planNonce,
  ]);

  const refreshCheck = useCallback(async () => {
    if (!selected || status !== "online") return;
    try {
      const check = await bridge.check(planRequest(selected));
      setLoaded((current) => (current ? { ...current, check } : current));
    } catch {
      // The next plan load will surface the error.
    }
  }, [selected?.id, selected?.versionId, selected?.loader, selected?.loaderVersion, selected?.platformId, status]);

  const enableFabric = async () => {
    if (!selected) return;
    setFabricBusy(true);
    try {
      const versions = await loaderVersions(selected.versionId);
      const stable = versions.find((entry) => entry.stable) ?? versions[0];
      if (!stable) throw new Error(`Fabric does not list a loader for ${selected.versionId} yet.`);
      updateInstance(selected.id, { loader: "fabric", loaderVersion: stable.version });
      toast(`Fabric ${stable.version} enabled. Install files, then mods will load.`, "success");
    } catch (cause) {
      toast(cause instanceof Error ? cause.message : "Could not enable Fabric", "error");
    } finally {
      setFabricBusy(false);
    }
  };

  const launchDirect = useCallback(async () => {
    if (!selected) return;
    const active = resolveActive();
    if (!active) {
      toast("Add an account before launching.", "error");
      navigate("accounts");
      return;
    }
    if (status !== "online") {
      toast("Start the bridge to launch Java Edition.", "error");
      return;
    }
    const settings = launchSettings(selected, view.state.settings);
    const request: LaunchRequest = {
      ...planRequest(selected),
      instanceId: selected.id,
      ...(active.kind === "microsoft"
        ? { sessionId: active.id }
        : { offlineName: active.name, offlineUuid: active.uuid }),
      javaPath: settings.javaPath,
      settings,
      cosmetics: cosmeticsFor(active),
    };
    try {
      const result = await bridge.launch(request);
      rememberJob(selected.id, result.jobId);
      setJobId(result.jobId);
      setTab("console");
      touchInstance(selected.id);
      toast(`Launching ${versionLabel(selected.name, selected.versionId)}`, "info");
    } catch (cause) {
      toast(cause instanceof Error ? cause.message : "Could not launch", "error");
    }
  }, [selected?.id, selected?.versionId, selected?.loader, selected?.loaderVersion, selected?.platformId, status, view.state.settings, view.state.active]);

  const startInstall = useCallback(
    async (thenLaunch: boolean) => {
      if (!selected || status !== "online") return;
      try {
        const result = await bridge.install({ ...planRequest(selected), instanceId: selected.id });
        pendingLaunch.current = thenLaunch;
        rememberJob(selected.id, result.jobId);
        setJobId(result.jobId);
        setTab("console");
      } catch (cause) {
        toast(cause instanceof Error ? cause.message : "Could not install", "error");
      }
    },
    [selected?.id, selected?.versionId, selected?.loader, selected?.loaderVersion, selected?.platformId, status],
  );

  useEffect(() => {
    if (!feed || feed.status === "running") return;
    if (handled.current === feed.id) return;
    handled.current = feed.id;
    if (feed.status === "done") {
      if (feed.kind === "install") {
        setLoaded((current) => (current?.check ? { ...current, check: { ...current.check, missing: 0, missingList: [] } } : current));
        refreshCheck();
        if (pendingLaunch.current) {
          pendingLaunch.current = false;
          launchDirect();
        } else {
          toast(feed.message || "Install complete", "success");
        }
      } else if (feed.kind === "launch") {
        toast("Game exited", "success");
        refreshCheck();
      }
    } else if (feed.status === "error") {
      pendingLaunch.current = false;
      toast(feed.message || "The job failed", "error");
    }
  }, [feed?.id, feed?.status]);

  useEffect(() => {
    if (tab !== "console" || !consoleRef.current) return;
    consoleRef.current.scrollTop = consoleRef.current.scrollHeight;
  }, [tab, feed?.lines.length]);

  const play = () => {
    if (!selected) return;
    if (!account) {
      toast("Add an account before launching.", "error");
      navigate("accounts");
      return;
    }
    if (status !== "online") {
      toast("Start the bridge to launch Java Edition.", "error");
      return;
    }
    if (feed?.kind === "install" && feed.status === "running") {
      pendingLaunch.current = true;
      setTab("console");
      toast("Files are still installing — the game starts as soon as they are ready.", "info");
      return;
    }
    if (!loaded?.check) {
      playAfterCheck.current = true;
      toast("Checking the instance files…", "info");
      refreshCheck();
      return;
    }
    if (loaded.check.missing > 0) {
      toast("Installing the missing files, then launching…", "info");
      startInstall(true);
      return;
    }
    launchDirect();
  };

  useEffect(() => {
    if (!playAfterCheck.current || !loaded?.check) return;
    playAfterCheck.current = false;
    if (loaded.check.missing > 0) startInstall(true);
    else launchDirect();
    // The ref is a one-shot handoff from Play to the first completed file check.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded?.check, selected?.id]);

  useEffect(() => {
    if (!autoLaunch || !selected || !loaded?.check) return;
    setAutoLaunch(false);
    play();
    // play already captures the selected instance, account and bridge state
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoLaunch, selected?.id, loaded?.check]);

  const loadCommand = async () => {
    if (!selected || status !== "online") return;
    const active = resolveActive();
    if (!active) {
      setCommandError("Add an account to preview the command.");
      return;
    }
    setCommandBusy(true);
    setCommandError("");
    const settings = launchSettings(selected, view.state.settings);
    try {
      const result = await bridge.command({
        ...planRequest(selected),
        instanceId: selected.id,
        ...(active.kind === "microsoft"
          ? { sessionId: active.id }
          : { offlineName: active.name, offlineUuid: active.uuid }),
        javaPath: settings.javaPath,
        settings,
        cosmetics: cosmeticsFor(active),
      });
      setCommand(result);
    } catch (cause) {
      setCommandError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setCommandBusy(false);
    }
  };

  const openLaunchTab = () => {
    setTab("launch");
    if (!command && status === "online") loadCommand();
  };

  const createDone = (instance: Instance) => {
    setNewOpen(false);
    setSelectedId(instance.id);
  };

  const onDelete = () => {
    if (!selected) return;
    const index = instances.findIndex((instance) => instance.id === selected.id);
    deleteInstance(selected.id);
    const next = instances[index + 1] ?? instances[index - 1] ?? null;
    setSelectedId(next?.id ?? null);
    setDeleteOpen(false);
    toast("Instance removed", "success");
  };

  const plan = loaded?.plan ?? null;
  const check = loaded?.check ?? null;
  const javaRequired = plan?.javaMajor ?? null;
  const machineJava = health?.java?.[0]?.major;
  const selectedJava = useMemo(() => {
    if (!javaRequired) return null;
    return (health?.java ?? []).find((runtime) => runtime.major === javaRequired) ?? null;
  }, [health?.java, javaRequired]);
  const javaTooOld = Boolean(javaRequired && !selectedJava);
  const missingSet = useMemo(() => new Set((check?.missingList ?? []).map((file) => file.relPath)), [check]);
  const filteredFiles = useMemo(() => {
    if (!plan) return [];
    const query = fileSearch.trim().toLowerCase();
    return plan.files.filter(
      (file) => !query || file.name.toLowerCase().includes(query) || file.relPath.toLowerCase().includes(query),
    );
  }, [plan, fileSearch]);

  if (instances.length === 0) {
    return (
      <div className="stack">
        <Card className="java-empty">
          <div className="java-empty-art">
            <BrandMark size={96} />
          </div>
          <EmptyState
            icon="cube"
            title="No Java Edition instances yet"
            body="Create an instance from any Mojang version, optionally with Fabric. OneClient resolves the exact files and builds the launch command for this machine."
            action={
              <Button variant="primary" icon={<Icon name="plus" size={15} />} onClick={() => setNewOpen(true)}>
                Create your first instance
              </Button>
            }
          />
        </Card>
        <NewInstanceModal open={newOpen} onClose={() => setNewOpen(false)} onCreated={createDone} />
      </div>
    );
  }

  return (
    <div className="java-page">
      <aside className="instance-rail">
        <header className="instance-rail-head">
          <span className="eyebrow">INSTANCES</span>
          <IconButton icon="plus" label="New instance" onClick={() => setNewOpen(true)} />
        </header>
        <ul className="instance-list">
          {instances.map((instance) => (
            <li key={instance.id}>
              <button
                type="button"
                className={`instance-item ${selected?.id === instance.id ? "is-active" : ""}`}
                onClick={() => setSelectedId(instance.id)}
              >
                <VersionBanner
                  className="instance-item-banner"
                  versionId={instance.versionId}
                  loader={instance.loader}
                  seed={instance.id}
                />
                <span className="instance-avatar">
                  {instance.versionId.split(".")[0]}
                </span>
                <span className="instance-item-text">
                  <strong>{versionLabel(instance.name, instance.versionId)}</strong>
                  <small>
                    {instance.versionId}
                    {instance.loader === "fabric" ? " · Fabric" : " · Vanilla"}
                  </small>
                </span>
                {instance.lastPlayed ? <span className="instance-when">{relativeDate(instance.lastPlayed)}</span> : null}
              </button>
            </li>
          ))}
        </ul>
        <button type="button" className="instance-add" onClick={() => setNewOpen(true)}>
          <Icon name="plus" size={15} /> New instance
        </button>
        <div className="instance-rail-foot">
          <Chip tone={status === "online" ? "green" : "red"}>{status === "online" ? "Bridge online" : "Bridge offline"}</Chip>
        </div>
      </aside>

      <div className="instance-main">
        {!selected ? null : (
          <>
            <header className="instance-head has-banner">
              <VersionBanner
                className="instance-head-banner"
                versionId={selected.versionId}
                loader={selected.loader}
                seed={selected.id}
              />
              <span className="instance-big-avatar">{selected.versionId.split(".")[0]}</span>
              <div className="instance-head-text">
                <div className="instance-title-row">
                  <h2>{versionLabel(selected.name, selected.versionId)}</h2>
                  <Chip tone={selected.loader === "fabric" ? "gold" : "muted"}>
                    {selected.loader === "fabric" ? `Fabric ${selected.loaderVersion}` : "Vanilla"}
                  </Chip>
                  <Chip tone="muted">Browser</Chip>
                  {javaRequired ? (
                    <Chip tone={javaTooOld ? "gold" : "green"}>
                      Java {javaRequired}+{selectedJava ? ` · Java ${selectedJava.major}` : " · auto"}
                    </Chip>
                  ) : null}
                </div>
                <p>
                  {selected.versionId} · {selected.memoryMb / 1024} GB memory ·{" "}
                  {selected.lastPlayed ? `last played ${relativeDate(selected.lastPlayed)}` : "never launched"}
                </p>
              </div>
              <div className="instance-actions">
                <Button variant="primary" icon={<Icon name="play" size={15} />} onClick={play} disabled={status !== "online" || feed?.status === "running"}>
                  Play
                </Button>
                <Button
                  variant="outline"
                  icon={<Icon name="download" size={15} />}
                  onClick={() => startInstall(false)}
                  disabled={status !== "online" || feed?.status === "running"}
                >
                  {check?.missing ? "Install" : "Update"}
                </Button>
                <IconButton icon="refresh" label="Verify files" onClick={refreshCheck} disabled={status !== "online"} />
                <IconButton icon="trash" label="Remove instance" onClick={() => setDeleteOpen(true)} />
              </div>
            </header>

            {javaTooOld ? (
              <div className="notice">
                <Icon name="download" size={17} />
                <div>
                  <strong>Java {javaRequired} for this version</strong>
                  <p>
                    OneClient keeps a Java {javaRequired} runtime just for {selected.versionId}. If it is missing, it
                    downloads Eclipse Temurin {javaRequired} automatically when you press Play; your Java {machineJava}
                    installation is left untouched. 1.20.5 continues to use Java 21.
                  </p>
                </div>
                <Chip tone="gold">Auto-install</Chip>
              </div>
            ) : null}

            {selected.loader === "vanilla" ? (
              <div className="notice">
                <Icon name="layer" size={17} />
                <div>
                  <strong>Java mods need Fabric</strong>
                  <p>
                    This instance is Vanilla, so jars in its mods folder are ignored. Enable Fabric and OneClient will
                    resolve its libraries and load installed mods at launch.
                  </p>
                </div>
                <Button variant="secondary" size="sm" onClick={enableFabric} disabled={fabricBusy || status !== "online"}>
                  {fabricBusy ? "Enabling…" : "Enable Fabric"}
                </Button>
              </div>
            ) : null}

            <div className="tabs">
              {TABS.map((entry) => (
                <button
                  key={entry.id}
                  type="button"
                  className={tab === entry.id ? "is-active" : ""}
                  onClick={() => (entry.id === "launch" ? openLaunchTab() : setTab(entry.id))}
                >
                  <Icon name={entry.icon} size={15} />
                  {entry.label}
                  {entry.id === "files" && plan ? <span className="tab-count">{number(plan.counts.files)}</span> : null}
                  {entry.id === "console" && feed?.status === "running" ? <span className="tab-dot" /> : null}
                </button>
              ))}
            </div>

            {loadingPlan && !plan ? (
              <div className="instance-loading">
                <VersionBanner
                  className="instance-loading-banner"
                  versionId={selected.versionId}
                  loader={selected.loader}
                  seed={selected.id}
                />
                <div className="instance-loading-copy">
                  <span className="eyebrow">PREPARING INSTANCE</span>
                  <h3>{versionLabel(selected.name, selected.versionId)}</h3>
                  <p>Reading {selected.versionId} metadata, Java requirement and the file list…</p>
                  <div className="instance-loading-bar">
                    <span />
                  </div>
                  <div className="instance-loading-steps">
                    <span>Version metadata</span>
                    <span>Java check</span>
                    <span>Files & assets</span>
                  </div>
                </div>
              </div>
            ) : null}

            {planError ? (
              <div className="notice is-error">
                <Icon name="info" size={17} />
                <div>
                  <strong>Could not resolve this instance</strong>
                  <p>{planError}</p>
                </div>
                <Button variant="ghost" size="sm" onClick={() => setPlanNonce((value) => value + 1)}>
                  Retry
                </Button>
              </div>
            ) : null}

            {tab === "overview" && plan ? (
              <div className="stack">
                <div className="stat-grid">
                  <Stat
                    label="DOWNLOAD"
                    value={bytes(plan.totals.all)}
                    hint={`${number(plan.counts.files)} resolved files`}
                    icon="download"
                  />
                  <Stat
                    label="PRESENT"
                    value={check ? `${number(check.present)}` : "—"}
                    hint={check ? `${bytes(check.presentBytes)} on disk` : "bridge needed for a file check"}
                    icon="folder"
                    tone={check && check.missing === 0 ? "green" : undefined}
                  />
                  <Stat
                    label="ASSETS"
                    value={number(plan.counts.assets)}
                    hint={plan.assetIndex ? `index ${plan.assetIndex.id}` : "no asset index"}
                    icon="layer"
                  />
                  <Stat
                    label="LIBRARIES"
                    value={number(plan.counts.libraries)}
                    hint={`${plan.counts.excludedLibraries} filtered for this computer`}
                    icon="cube"
                  />
                </div>

                <div className="overview-grid">
                  <Card
                    title="Installation"
                    subtitle={
                      check
                        ? `${number(check.present)} present · ${number(check.missing)} missing`
                        : loaded?.local
                          ? "Preview only — the bridge is offline"
                          : "Checking files"
                    }
                    action={
                      <Button
                        variant="secondary"
                        size="sm"
                        icon={<Icon name="download" size={14} />}
                        onClick={() => startInstall(false)}
                        disabled={status !== "online" || feed?.status === "running"}
                      >
                        {check?.missing ? `Install ${bytes(check.missingBytes)}` : "Reinstall"}
                      </Button>
                    }
                  >
                    {feed && (feed.kind === "install" || feed.status === "running") ? (
                      <JobProgress feed={feed} plan={plan} onStop={() => stopJob(feed.id)} />
                    ) : (
                      <>
                        {check ? (
                          <Progress
                            value={percent(check.present, check.total)}
                            tone={check.missing === 0 ? "green" : "gold"}
                            label="Installed files"
                          />
                        ) : null}
                        <div className="chip-row">
                          {check ? (
                            <Chip tone={check.missing === 0 ? "green" : "gold"}>
                              {check.missing === 0 ? "All files ready" : `${number(check.missing)} files missing`}
                            </Chip>
                          ) : null}
                          {loaded?.local ? <Chip tone="muted">offline preview</Chip> : null}
                          {selected.loader === "fabric" ? <Chip tone="gold">Fabric</Chip> : null}
                        </div>
                        <p className="fineprint">
                          Every file is SHA-1 checked and written atomically. OneClient manages the install folder itself
                          and keeps each version separate.
                        </p>
                      </>
                    )}
                  </Card>

                  <Card title="Resolved version" subtitle="Straight from the manifest, after inheritance.">
                    <dl className="kv">
                      <div>
                        <dt>Manifest id</dt>
                        <dd className="mono">{plan.versionId}</dd>
                      </div>
                      <div>
                        <dt>Main class</dt>
                        <dd className="mono">{plan.mainClass}</dd>
                      </div>
                      <div>
                        <dt>Type</dt>
                        <dd>{plan.type ?? "release"}</dd>
                      </div>
                      <div>
                        <dt>Asset index</dt>
                        <dd>{plan.assetIndex ? `${plan.assetIndex.id} · ${number(plan.assetIndex.count)} objects` : "none"}</dd>
                      </div>
                      <div>
                        <dt>Java</dt>
                        <dd>{javaRequired ? `Java ${javaRequired}+` : "not declared"}</dd>
                      </div>
                      <div>
                        <dt>Account</dt>
                        <dd>{account ? `${account.name} (${account.kind})` : "none"}</dd>
                      </div>
                    </dl>
                  </Card>
                </div>

                <Card title="Account & launch" subtitle="Who the game will start as.">
                  <div className="account-brief">
                    <span className={`account-avatar ${account?.kind === "microsoft" ? "is-ms" : "is-offline"}`}>
                      {account?.name.slice(0, 1).toUpperCase() ?? "?"}
                    </span>
                    <div>
                      <strong>{account?.name ?? "No account selected"}</strong>
                      <p>
                        {account?.kind === "microsoft"
                          ? "Microsoft session, checked by the bridge before launch."
                          : account
                            ? "Offline session — usable in singleplayer and offline-mode servers."
                            : "Add an account to launch."}
                      </p>
                    </div>
                    <Button variant="ghost" size="sm" onClick={() => navigate("accounts")}>
                      {account ? "Manage" : "Sign in"}
                    </Button>
                  </div>
                  {plan.warnings.length ? (
                    <ul className="warning-list">
                      {plan.warnings.map((warning) => (
                        <li key={warning}>
                          <Icon name="info" size={14} /> {warning}
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </Card>
              </div>
            ) : null}

            {tab === "launch" && selected ? (
              <div className="launch-grid">
                <Card title="Launch settings" subtitle="Saved per instance in this browser.">
                  <div className="range-block">
                    <div className="range-row">
                      <span className="field-label">Memory</span>
                      <strong className="range-value">{(selected.memoryMb / 1024).toFixed(1)} GB</strong>
                    </div>
                    <input
                      className="range"
                      type="range"
                      min={1024}
                      max={Math.min(16384, Math.max(2048, health?.host.ramMb ?? 8192))}
                      step={512}
                      value={selected.memoryMb}
                      onChange={(event) => updateInstance(selected.id, { memoryMb: Number(event.target.value) })}
                    />
                    <div className="range-scale">
                      <span>1 GB</span>
                      <span>{health ? `${bytes(health.host.ramMb * 1024 * 1024)} host` : "host unknown"}</span>
                      <span>{Math.min(16, Math.floor((health?.host.ramMb ?? 8192) / 1024))} GB</span>
                    </div>
                  </div>

                  <div className="field-row">
                    <Field label="Window width">
                      <input
                        className="input"
                        type="number"
                        min={320}
                        value={selected.width ?? 854}
                        onChange={(event) => updateInstance(selected.id, { width: Number(event.target.value) || 854 })}
                      />
                    </Field>
                    <Field label="Window height">
                      <input
                        className="input"
                        type="number"
                        min={240}
                        value={selected.height ?? 480}
                        onChange={(event) => updateInstance(selected.id, { height: Number(event.target.value) || 480 })}
                      />
                    </Field>
                  </div>

                  <Toggle
                    checked={Boolean(selected.fullscreen)}
                    onChange={(value) => updateInstance(selected.id, { fullscreen: value })}
                    label="Force fullscreen"
                    hint="Adds --fullscreen to the game arguments."
                  />

                  <Field label="Extra JVM arguments" hint="Split on whitespace; quotes keep spaces. Collector flags override the automatic choice.">
                    <input
                      className="input mono"
                      value={selected.jvmArgs ?? ""}
                      placeholder="-XX:+UseG1GC -Dfoo=bar"
                      onChange={(event) => updateInstance(selected.id, { jvmArgs: event.target.value })}
                    />
                  </Field>

                  <Field label="Extra game arguments">
                    <input
                      className="input mono"
                      value={selected.gameArgs ?? ""}
                      placeholder="--demo --quickPlaySingleplayer world"
                      onChange={(event) => updateInstance(selected.id, { gameArgs: event.target.value })}
                    />
                  </Field>

                  <Field label="Java override for this instance" hint="Leave empty to use Settings > Java runtime.">
                    <input
                      className="input mono"
                      value={selected.javaPath ?? ""}
                      placeholder="auto"
                      onChange={(event) => updateInstance(selected.id, { javaPath: event.target.value })}
                    />
                  </Field>

                  <div className="button-row">
                    <Button variant="primary" icon={<Icon name="play" size={15} />} onClick={play} disabled={status !== "online"}>
                      Launch with {account?.name ?? "no account"}
                    </Button>
                    <Button variant="outline" icon={<Icon name="terminal" size={15} />} onClick={loadCommand} disabled={status !== "online" || commandBusy}>
                      {commandBusy ? <Spinner /> : null} Refresh command
                    </Button>
                  </div>
                </Card>

                <div className="stack">
                  <Card title="Command preview" subtitle="Exactly what the bridge will spawn, token redacted.">
                    {status !== "online" ? (
                      <p className="muted small">The command is assembled by the bridge's Java runtime and path context.</p>
                    ) : commandError ? (
                      <p className="field-error">{commandError}</p>
                    ) : command ? (
                      <>
                        <pre className="command">{command.commandLine}</pre>
                        <div className="chip-row">
                          <Chip tone="muted">{command.args.length} arguments</Chip>
                          <Chip tone="muted">Java {command.java.major}</Chip>
                          <Chip tone={command.missing.length ? "red" : "green"}>
                            {command.missing.length ? `${command.missing.length} missing` : "classpath ready"}
                          </Chip>
                          <CopyButton value={command.commandLine} label="Copy command" />
                        </div>
                        <p className="fineprint mono">cwd {command.gameDir}</p>
                        {command.droppedFlags.length ? (
                          <p className="field-error">Dropped unsupported flags: {command.droppedFlags.join(" ")}</p>
                        ) : null}
                      </>
                    ) : (
                      <div className="signin-wait">
                        <Spinner /> <span>Building the command…</span>
                      </div>
                    )}
                  </Card>

                  <Card title="JVM tuning" subtitle="Ported from OneClient's performance flags.">
                    <ul className="plain-list">
                      <li>
                        <strong>Collector</strong>
                        <span>
                          G1 for normal heaps, generational ZGC when the heap, RAM and cores all qualify, or your own
                          collector flag.
                        </span>
                      </li>
                      <li>
                        <strong>Heap</strong>
                        <span>
                          {selected.memoryMb} MB max, 512 MB initial unless your JVM arguments override them.
                        </span>
                      </li>
                      <li>
                        <strong>Flags</strong>
                        <span>Only flags this runtime supports are kept; the rest are reported, not silently lost.</span>
                      </li>
                    </ul>
                  </Card>
                </div>
              </div>
            ) : null}

            {tab === "files" && plan ? (
              <Card
                title="Resolved files"
                subtitle={`${number(plan.counts.files)} jars and configs · ${number(plan.counts.assets)} asset objects are fetched separately`}
                action={
                  <div className="search-box search-box-sm">
                    <Icon name="search" size={14} />
                    <input
                      className="input"
                      placeholder="Filter files"
                      value={fileSearch}
                      onChange={(event) => setFileSearch(event.target.value)}
                    />
                  </div>
                }
              >
                <div className="file-table-wrap">
                  <table className="file-table">
                    <thead>
                      <tr>
                        <th>File</th>
                        <th>Kind</th>
                        <th>Size</th>
                        <th>Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredFiles.map((file) => (
                        <tr key={file.relPath}>
                          <td>
                            <span className="mono file-name">{file.name}</span>
                            <span className="mono file-path">{file.relPath}</span>
                          </td>
                          <td>
                            <Chip tone="muted">{file.kind}</Chip>
                          </td>
                          <td className="mono">{bytes(file.size)}</td>
                          <td>
                            {check ? (
                              missingSet.has(file.relPath) ? (
                                <Chip tone="red">missing</Chip>
                              ) : check.missing === 0 ? (
                                <Chip tone="green">present</Chip>
                              ) : (
                                <Chip tone="muted">unknown</Chip>
                              )
                            ) : (
                              <Chip tone="muted">preview</Chip>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {filteredFiles.length === 0 ? <p className="muted small">No files match that filter.</p> : null}
              </Card>
            ) : null}

            {tab === "console" ? (
              <Card
                title="Console"
                subtitle={feed ? `${feed.kind} · ${feed.status}` : "Install and launch output appears here."}
                action={
                  <div className="button-row">
                    {feed?.status === "running" ? (
                      <Button variant="danger" size="sm" icon={<Icon name="stop" size={13} />} onClick={() => stopJob(feed.id)}>
                        Stop
                      </Button>
                    ) : null}
                    {feed ? (
                      <Button variant="ghost" size="sm" onClick={() => clearJobLog(feed.id)}>
                        Clear
                      </Button>
                    ) : null}
                    <Button variant="ghost" size="sm" icon={<Icon name="download" size={14} />} onClick={() => startInstall(false)} disabled={status !== "online"}>
                      Install
                    </Button>
                    <Button variant="secondary" size="sm" icon={<Icon name="play" size={14} />} onClick={play} disabled={status !== "online"}>
                      Launch
                    </Button>
                  </div>
                }
              >
                {feed?.status === "running" && feed.progress ? (
                  <Progress
                    value={percent(feed.progress.doneBytes ?? 0, feed.progress.totalBytes ?? plan?.totals.all ?? 0)}
                    label="Job progress"
                  />
                ) : null}
                {feed?.message ? <p className="small muted">{feed.message}</p> : null}
                <div className="console" ref={consoleRef}>
                  {!feed || feed.lines.length === 0 ? (
                    <div className="console-empty">
                      <Icon name="terminal" size={22} />
                      <span>{feed ? "Waiting for output…" : "Launch or install this instance to see the console."}</span>
                    </div>
                  ) : (
                    feed.lines.map((line) => (
                      <div key={`${line.seq}-${line.line.slice(0, 12)}`} className={`console-line is-${line.level}`}>
                        <span className="console-gutter">{line.seq}</span>
                        <span>{line.line}</span>
                      </div>
                    ))
                  )}
                </div>
              </Card>
            ) : null}

            {tab === "mods" ? (
              <ModsPanel
                instanceId={selected.id}
                versionId={selected.versionId}
                online={status === "online"}
                loader={selected.loader}
              />
            ) : null}
          </>
        )}
      </div>

      <NewInstanceModal open={newOpen} onClose={() => setNewOpen(false)} onCreated={createDone} />

      <ConfirmDialog
        open={deleteOpen}
        title="Remove this instance?"
        body={
          <p>
            Remove <strong>{selected?.name}</strong> from OneClient? The definition and launch settings are deleted.
            Game files, worlds and mods stay in the OneClient data folder.
          </p>
        }
        confirmLabel="Remove instance"
        danger
        onConfirm={onDelete}
        onClose={() => setDeleteOpen(false)}
      />

    </div>
  );
}
