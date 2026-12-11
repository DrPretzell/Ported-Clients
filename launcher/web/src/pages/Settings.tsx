import { useEffect, useState } from "react";
import { refreshHealth, useBridge } from "../lib/bridgeStore";
import { bytes, number } from "../lib/format";
import { clearCache, cacheStats, resetMetadataCache } from "../lib/meta";
import { updateSettings, useView, wipeLocalData } from "../lib/store";
import { Icon } from "../components/Icons";
import {
  Button,
  Card,
  Chip,
  ConfirmDialog,
  CopyButton,
  Field,
  Progress,
  Toggle,
  toast,
} from "../components/ui";

export function SettingsPage() {
  const view = useView();
  const { health, status } = useBridge();
  const [cache, setCache] = useState<{ entries: number }>({ entries: 0 });
  const [resetOpen, setResetOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    cacheStats().then(setCache).catch(() => {});
  }, []);

  const settings = view.state.settings;
  const maxMemory = Math.min(16384, Math.max(2048, health?.host.ramMb ?? 8192));
  const javaOptions = health?.java ?? [];

  const clearMetadata = async () => {
    setBusy(true);
    try {
      await clearCache();
      resetMetadataCache();
      setCache({ entries: 0 });
      toast("Cached Mojang metadata cleared", "success");
    } catch (cause) {
      toast(cause instanceof Error ? cause.message : "Could not clear the cache", "error");
    } finally {
      setBusy(false);
    }
  };

  const resetAll = () => {
    wipeLocalData();
    resetMetadataCache();
    clearCache().catch(() => {});
    setResetOpen(false);
    setCache({ entries: 0 });
    toast("Local client data reset", "success");
  };

  return (
    <div className="stack">
      <Card title="Offline & network" subtitle="No Microsoft account or connection is needed. Register an offline client in this browser.">
        <Toggle
          checked={settings.offlineMode}
          onChange={(value) => {
            updateSettings({ offlineMode: value });
            toast(
              value
                ? "Offline mode on — Mojang metadata will come from the cache"
                : "Offline mode off — metadata will refresh from Mojang",
              "info",
            );
          }}
          label="Offline mode"
          hint="Plan and preview installed versions from cached manifests only. Installation still needs the network."
        />
        <div className="settings-rows">
          <div className="settings-row">
            <span>Network status</span>
            <Chip tone={navigator.onLine ? "green" : "muted"} icon={navigator.onLine ? "globe" : "wifioff"}>
              {navigator.onLine ? "Connected" : "No internet"}
            </Chip>
          </div>
          <div className="settings-row">
            <span>Bridge</span>
            <Chip tone={status === "online" ? "green" : status === "connecting" ? "muted" : "red"}>
              {status === "online" ? `Online · v${health?.version ?? ""}` : status === "connecting" ? "Checking" : "Offline"}
            </Chip>
          </div>
          <div className="settings-row">
            <span>Cached metadata</span>
            <span className="value">
              {number(cache.entries)} response{cache.entries === 1 ? "" : "s"}{" "}
              <Button variant="quiet" size="sm" onClick={clearMetadata} disabled={busy || !cache.entries}>
                Clear
              </Button>
            </span>
          </div>
        </div>
      </Card>

      <Card title="New instance defaults" subtitle="Existing instances keep their own settings.">
        <div className="range-row">
          <div>
            <span className="field-label">Default memory</span>
            <p className="field-hint">Applied to new instances. Java Edition can change it per instance later.</p>
          </div>
          <strong className="range-value">{(settings.defaultMemoryMb / 1024).toFixed(1)} GB</strong>
        </div>
        <input
          className="range"
          type="range"
          min={1024}
          max={maxMemory}
          step={512}
          value={Math.min(settings.defaultMemoryMb, maxMemory)}
          onChange={(event) => updateSettings({ defaultMemoryMb: Number(event.target.value) })}
        />
        <div className="range-scale">
          <span>1 GB</span>
          <span>{health ? `${bytes(health.host.ramMb * 1024 * 1024)} installed` : "host RAM unknown"}</span>
          <span>{(maxMemory / 1024).toFixed(0)} GB</span>
        </div>
      </Card>

      <Card
        title="Java runtime"
        subtitle="Used when Java Edition starts. The bridge probes PATH, JAVA_HOME and the usual install folders."
        action={
          <Button variant="ghost" size="sm" icon={<Icon name="refresh" size={14} />} onClick={() => refreshHealth()}>
            Rescan
          </Button>
        }
      >
        {javaOptions.length === 0 ? (
          <div className="notice is-warn">
            <Icon name="info" size={17} />
            <div>
              <strong>No Java runtime found</strong>
              <p>
                Java Edition needs a runtime. Install Java 21 or newer from{" "}
                <a className="link" href="https://adoptium.net" target="_blank" rel="noreferrer">
                  Adoptium
                </a>
                , then rescan.
              </p>
            </div>
          </div>
        ) : (
          <div className="java-list">
            {javaOptions.map((runtime) => (
              <button
                key={runtime.path}
                type="button"
                className={`java-option ${settings.javaPath === runtime.path ? "is-active" : ""}`}
                onClick={() =>
                  updateSettings({ javaPath: settings.javaPath === runtime.path ? "" : runtime.path })
                }
              >
                <span className="java-version">Java {runtime.major}</span>
                <span className="mono java-path">{runtime.path}</span>
                {settings.javaPath === runtime.path ? <Chip tone="gold">Preferred</Chip> : null}
              </button>
            ))}
          </div>
        )}

        <Field
          label="Custom Java path (optional)"
          hint="Leave empty to auto-pick a runtime that satisfies the version. A per-instance override wins over this."
        >
          <div className="input-row">
            <input
              className="input mono"
              value={settings.javaPath}
              placeholder={javaOptions[0]?.path ?? "C:\\Program Files\\Java\\…\\java.exe"}
              onChange={(event) => updateSettings({ javaPath: event.target.value })}
            />
            {settings.javaPath ? (
              <Button variant="ghost" size="sm" onClick={() => updateSettings({ javaPath: "" })}>
                Auto
              </Button>
            ) : null}
          </div>
        </Field>
      </Card>

      <Card title="Storage" subtitle="Everything OneClient writes stays in one folder.">
        <div className="settings-rows">
          <div className="settings-row">
            <span>Data folder</span>
            <span className="value mono small">
              {health?.home ?? "bridge offline"} {health?.home ? <CopyButton value={health.home} /> : null}
            </span>
          </div>
          <div className="settings-row">
            <span>Offline accounts</span>
            <span className="value">{view.state.accounts.length} saved in this browser</span>
          </div>
          <div className="settings-row">
            <span>Instances</span>
            <span className="value">{view.state.instances.length} definitions</span>
          </div>
        </div>
        {busy ? <Progress value={60} label="Working" /> : null}
      </Card>

      <Card title="About OneClient" subtitle="The same launcher, running in your browser.">
        <div className="about-grid">
          <div>
            <h4>What this is</h4>
            <p>
              OneClient is Polyfrost's open-source Minecraft client. This browser port keeps its Home, Versions, Browse
              and Wardrobe shell and runs the launcher engine in the tab; a local bridge adds file writes, Microsoft
              auth and JVM spawning.
            </p>
          </div>
          <div>
            <h4>What is not bundled</h4>
            <p>
              No Minecraft assets, no game jar and no Microsoft token. Java Edition downloads from Mojang on demand,
              and offline accounts never touch the network.
            </p>
          </div>
        </div>
        <div className="chip-row">
          <Chip tone="gold">v2.11.0</Chip>
          <Chip tone="muted">React + TypeScript</Chip>
          <Chip tone="muted">shared ES engine</Chip>
          <Chip tone="muted">Bun bridge</Chip>
        </div>
        <div className="link-row">
          <a className="link" href="https://github.com/Polyfrost/OneLauncher" target="_blank" rel="noreferrer">
            OneLauncher source <Icon name="external" size={13} />
          </a>
        </div>
        <div className="danger-zone">
          <div>
            <strong>Reset client data</strong>
            <p>Deletes offline accounts, instances, servers, settings and cached metadata in this browser. It does not touch game files.</p>
          </div>
          <Button variant="danger" size="sm" onClick={() => setResetOpen(true)}>
            Reset
          </Button>
        </div>
      </Card>

      <ConfirmDialog
        open={resetOpen}
        title="Reset all local client data?"
        body={
          <>
            <p>
              Offline accounts, instances, saved servers and settings will be removed from this browser. Cached
              metadata is cleared too.
            </p>
            <p className="muted">
              Game files in the OneClient data folder and Microsoft sessions stay.
            </p>
          </>
        }
        confirmLabel="Reset everything"
        danger
        onConfirm={resetAll}
        onClose={() => setResetOpen(false)}
      />

    </div>
  );
}
