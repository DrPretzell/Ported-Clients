import { useEffect, useMemo, useState } from "react";
import { Icon } from "../components/Icons";
import { Button, toast } from "../components/ui";
import { bridge } from "../lib/bridge";
import { useBridge } from "../lib/bridgeStore";
import type { Route } from "../lib/hooks";
import { loaderVersions } from "../lib/meta";
import { planRequest, updateInstance, useView } from "../lib/store";
import { waitForJob } from "../lib/jobs";
import { versionLabel } from "../lib/versionLabel";

interface ModrinthHit {
  project_id: string;
  slug: string;
  title: string;
  description: string;
  icon_url: string | null;
  downloads: number;
  follows: number;
  author: string;
  categories: string[];
  loaders: string[];
}

const compact = new Intl.NumberFormat(undefined, { notation: "compact", maximumFractionDigits: 1 });

function strings(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === "string") : [];
}

function normalizeHit(value: unknown): ModrinthHit | null {
  if (!value || typeof value !== "object") return null;
  const raw = value as Record<string, unknown>;
  const projectId = typeof raw.project_id === "string" ? raw.project_id : "";
  const slug = typeof raw.slug === "string" ? raw.slug : projectId;
  if (!projectId || !slug) return null;
  return {
    project_id: projectId,
    slug,
    title: String(raw.title ?? slug),
    description: String(raw.description ?? ""),
    icon_url: typeof raw.icon_url === "string" ? raw.icon_url : null,
    downloads: Number(raw.downloads) || 0,
    follows: Number(raw.follows) || 0,
    author: String(raw.author ?? "unknown"),
    categories: strings(raw.categories),
    loaders: strings(raw.loaders),
  };
}

export function BrowsePage({ navigate }: { navigate: (route: Route) => void }) {
  const view = useView();
  const { status } = useBridge();
  const [input, setInput] = useState("");
  const [query, setQuery] = useState("");
  const [reloadKey, setReloadKey] = useState(0);
  const [hits, setHits] = useState<ModrinthHit[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [targetId, setTargetId] = useState("");
  const [installing, setInstalling] = useState<string | null>(null);
  const [installed, setInstalled] = useState<Record<string, string>>({});

  const instances = view.state.instances;
  const targets = useMemo(
    () => [...instances].sort((a, b) => (a.loader === b.loader ? b.createdAt - a.createdAt : a.loader === "fabric" ? -1 : 1)),
    [instances],
  );
  const target = targets.find((instance) => instance.id === targetId) ?? targets[0] ?? null;

  useEffect(() => {
    if (!targets.some((instance) => instance.id === targetId)) {
      setTargetId(targets[0]?.id ?? "");
    }
  }, [targets, targetId]);

  useEffect(() => {
    let cancelled = false;
    const controller = new AbortController();
    const facets = encodeURIComponent(JSON.stringify([["project_type:mod"]]));
    const url =
      `https://api.modrinth.com/v2/search?query=${encodeURIComponent(query)}` +
      `&limit=18&index=${query ? "relevance" : "downloads"}&facets=${facets}`;

    setLoading(true);
    setError("");
    fetch(url, { signal: controller.signal })
      .then((response) => {
        if (!response.ok) throw new Error(`Modrinth returned ${response.status}`);
        return response.json() as Promise<{ hits?: unknown[] }>;
      })
      .then((data) => {
        if (cancelled) return;
        const list = Array.isArray(data.hits) ? data.hits : [];
        setHits(list.map(normalizeHit).filter((hit): hit is ModrinthHit => hit !== null));
      })
      .catch((cause) => {
        if (cancelled || (cause instanceof Error && cause.name === "AbortError")) return;
        setHits([]);
        setError(
          cause instanceof Error ? `${cause.message}. Browse needs an internet connection.` : "Browse needs an internet connection.",
        );
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [query, reloadKey]);

  const install = async (mod: ModrinthHit) => {
    if (!target) {
      toast("Create a Fabric version first, then come back to install mods.", "error");
      navigate("versions");
      return;
    }
    if (status !== "online") {
      toast("Start the OneClient bridge to install mods.", "error");
      return;
    }
    setInstalling(mod.project_id);
    try {
      let instance = target;
      if (instance.loader !== "fabric") {
        const versions = await loaderVersions(instance.versionId);
        const stable = versions.find((entry) => entry.stable) ?? versions[0];
        if (!stable) throw new Error(`Fabric does not list a loader for ${instance.versionId} yet.`);
        updateInstance(instance.id, { loader: "fabric", loaderVersion: stable.version });
        instance = { ...instance, loader: "fabric", loaderVersion: stable.version };
        toast(`Fabric ${stable.version} enabled on ${versionLabel(instance.name, instance.versionId)}`, "info");
      }

      // A mod only loads once Fabric's own files are on disk. Browsing installs
      // them here, so "Enable Fabric & install" ends with a launchable instance
      // instead of asking the player to finish the job in Versions.
      const missing = await bridge.check(planRequest(instance));
      if (missing.missing > 0) {
        toast(`Downloading ${missing.missing} file(s) for ${versionLabel(instance.name, instance.versionId)}`, "info");
        const job = await bridge.install({ ...planRequest(instance), instanceId: instance.id });
        const state = await waitForJob(job.jobId);
        if (state.status !== "done") throw new Error(state.message || "The instance files did not install.");
      }

      const result = await bridge.installMod(instance.id, mod.project_id, instance.versionId);
      setInstalled((current) => ({ ...current, [mod.project_id]: result.installed.name }));
      const extra = result.installed.dependencies.length
        ? ` (+${result.installed.dependencies.length} dependenc${result.installed.dependencies.length === 1 ? "y" : "ies"})`
        : "";
      toast(
        `Installed ${result.installed.name} into ${versionLabel(instance.name, instance.versionId)}${extra}. Press Play to run it.`,
        "success",
      );
      if (result.warnings?.length) toast(result.warnings[0], "info");
    } catch (cause) {
      toast(cause instanceof Error ? cause.message : "Could not install that mod", "error");
    } finally {
      setInstalling(null);
    }
  };

  return (
    <div className="oc-browse">
      <form
        className="oc-search"
        onSubmit={(event) => {
          event.preventDefault();
          setQuery(input.trim());
        }}
      >
        <Icon name="search" size={18} />
        <input
          value={input}
          onChange={(event) => setInput(event.target.value)}
          placeholder="Search mods on Modrinth"
          aria-label="Search mods on Modrinth"
        />
        <Button variant="primary" size="sm" type="submit">
          Search
        </Button>
      </form>

      <div className="oc-install-bar">
        <span className="oc-install-label">
          <Icon name="download" size={14} /> Install to
        </span>
        {targets.length ? (
          <select value={target?.id ?? ""} onChange={(event) => setTargetId(event.target.value)} aria-label="Install mods to">
            {targets.map((instance) => (
              <option key={instance.id} value={instance.id}>
                {versionLabel(instance.name, instance.versionId)} ·{" "}
                {instance.loader === "fabric" ? `Fabric ${instance.loaderVersion}` : "Vanilla"}
              </option>
            ))}
          </select>
        ) : (
          <span className="oc-install-hint">Create a version first, then install mods into it.</span>
        )}
        <Button variant="secondary" size="sm" onClick={() => navigate("versions")}>
          {targets.length ? "Manage versions" : "Create version"}
        </Button>
      </div>

      <div className="oc-browse-meta">
        <span>{loading ? "Loading mods…" : query ? `Results for “${query}”` : "Most downloaded mods"}</span>
        <a href="https://modrinth.com/mods" target="_blank" rel="noreferrer" className="oc-link">
          Modrinth <Icon name="external" size={13} />
        </a>
      </div>

      {error ? (
        <div className="oc-empty is-error">
          <Icon name="info" size={22} />
          <p>{error}</p>
          <Button variant="secondary" size="sm" onClick={() => setReloadKey((value) => value + 1)}>
            Try again
          </Button>
        </div>
      ) : null}

      {!error && !loading && hits.length === 0 ? (
        <div className="oc-empty">
          <Icon name="search" size={22} />
          <p>No mods matched that search.</p>
        </div>
      ) : null}

      <div className="oc-mod-grid">
        {hits.map((mod) => {
          const done = installed[mod.project_id];
          const busy = installing === mod.project_id;
          return (
            <article key={mod.project_id} className="oc-mod-card">
              <a className="oc-mod-main" href={`https://modrinth.com/mod/${mod.slug}`} target="_blank" rel="noreferrer">
                <span className="oc-mod-icon">
                  {mod.icon_url ? <img src={mod.icon_url} alt="" loading="lazy" /> : <Icon name="cube" size={24} />}
                </span>
                <span className="oc-mod-text">
                  <strong>{mod.title}</strong>
                  <small>by {mod.author}</small>
                  <p>{mod.description}</p>
                  <span className="oc-mod-meta">
                    <span>
                      <Icon name="download" size={13} /> {compact.format(mod.downloads)}
                    </span>
                    {mod.categories.slice(0, 2).map((category) => (
                      <span key={category} className="oc-mod-tag">
                        {category}
                      </span>
                    ))}
                    {mod.loaders.includes("fabric") ? <span className="oc-mod-tag">Fabric</span> : null}
                  </span>
                </span>
              </a>
              <div className="oc-mod-foot">
                <span className={done ? "oc-mod-done" : "oc-mod-foot-note"}>
                  {done ? (
                    <>
                      <Icon name="check" size={13} /> {done}
                    </>
                  ) : target ? (
                    <>
                      {target.loader === "fabric" ? "Latest build for" : "Enable Fabric for"} {target.versionId}
                    </>
                  ) : (
                    <>Create a version first</>
                  )}
                </span>
                <Button
                  variant={done ? "secondary" : "primary"}
                  size="sm"
                  icon={<Icon name="download" size={14} />}
                  onClick={() => install(mod)}
                  disabled={!target || busy || status !== "online"}
                  title={!target ? "Create a version first" : status !== "online" ? "Start the OneClient bridge first" : undefined}
                >
                  {busy
                    ? "Installing…"
                    : done
                      ? "Install again"
                      : target?.loader === "fabric"
                        ? "Install"
                        : "Enable Fabric & install"}
                </Button>
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
}
