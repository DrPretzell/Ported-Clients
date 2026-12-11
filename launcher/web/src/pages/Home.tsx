import { useEffect, useState } from "react";
import { useBridge } from "../lib/bridgeStore";
import { relativeDate } from "../lib/format";
import { focusInstance, requestNewInstance, type Route } from "../lib/hooks";
import { resolveActive, useView } from "../lib/store";
import { BrandMark } from "../components/Logo";
import { Icon } from "../components/Icons";
import { VersionBanner } from "../components/VersionBanner";
import { useVersionArt } from "../lib/versionArt";
import { cleanVersionLabel, versionLabel } from "../lib/versionLabel";
import { toast } from "../components/ui";
import { openWebClient } from "../lib/webClient";
import type { Instance } from "../lib/types";

function sortInstances(instances: Instance[]): Instance[] {
  return [...instances].sort((a, b) => (b.lastPlayed ?? b.createdAt) - (a.lastPlayed ?? a.createdAt));
}

function titleOf(instance: Instance): string {
  return versionLabel(instance.name, instance.versionId);
}

/** The release name is in the version-art file, the same name the desktop shows. */
function artName(url: string | null): string | null {
  if (!url) return null;
  const file = decodeURIComponent(url.split("/").pop() ?? "").replace(/\.(webp|png|jpe?g)$/i, "");
  const name = file
    .replace(/[_-]v?\d+(?:\.\d+)*$/i, "")
    .replace(/[_-]+/g, " ")
    .trim();
  if (!name || /background/i.test(name) || name.length > 42) return null;
  return name.replace(/\b[a-z]/g, (letter) => letter.toUpperCase());
}

export function HomePage({ navigate }: { navigate: (route: Route) => void }) {
  const view = useView();
  const { status } = useBridge();
  const account = resolveActive(view);
  const instances = sortInstances(view.state.instances);
  const active = instances[0] ?? null;
  const [heroFailed, setHeroFailed] = useState(false);
  // The active instance's real version art is the Home hero, not a flat brand
  // panel; the old brand image is only the offline/no-instance fallback.
  const heroArt = useVersionArt(active?.versionId ?? "", status);
  const versionName = artName(heroArt);

  useEffect(() => setHeroFailed(false), [heroArt]);

  const play = () => {
    if (!account) {
      toast("Add an account before playing.", "error");
      navigate("accounts");
      return;
    }
    if (!openWebClient()) {
      toast("The browser blocked the new tab. Allow pop-ups, then try again.", "error");
      navigate("client");
      return;
    }
    toast("Browser client opened in a new tab", "success");
  };

  return (
    <div className="oc-home">
      <section className="oc-hero" aria-label="Active version">
        <img
          className="oc-hero-art"
          src={active && heroArt && !heroFailed ? heroArt : "/brand/home.jpg"}
          alt=""
          draggable={false}
          onError={() => setHeroFailed(true)}
        />
        <div className="oc-hero-vignette" aria-hidden="true" />
        <div className="oc-hero-fade" aria-hidden="true" />

        <div className="oc-hero-inner">
          {active ? (
            <div className="oc-active">
              <h1 className="oc-active-title" title={titleOf(active)}>
                {titleOf(active)}{" "}
                {active.loader === "fabric" ? <span className="oc-active-fabric">Fabric</span> : null}
              </h1>
              <p className="oc-active-sub">
                OneClient · {versionName ?? active.versionId}
              </p>
              <div className="oc-active-actions">
                <button type="button" className="oc-play" onClick={play}>
                  Play in browser
                </button>
                <button
                  type="button"
                  className="oc-icon-button"
                  title="Version settings"
                  aria-label="Version settings"
                  onClick={() => {
                    focusInstance(active.id);
                    navigate("versions");
                  }}
                >
                  <Icon name="settings" size={20} />
                </button>
              </div>
            </div>
          ) : (
            <div className="oc-active">
              <h1 className="oc-active-title">No versions yet</h1>
              <p className="oc-active-sub">OneClient · create a version to start playing.</p>
              <div className="oc-active-actions">
                <button
                  type="button"
                  className="oc-play"
                  onClick={() => {
                    requestNewInstance();
                    navigate("versions");
                  }}
                >
                  Create a version
                </button>
                <button type="button" className="oc-icon-button" title="Accounts" onClick={() => navigate("accounts")}>
                  <Icon name="user" size={20} />
                </button>
              </div>
            </div>
          )}

          {instances.length ? (
            <div className="oc-recents" aria-label="Recent versions">
              {instances.slice(0, 4).map((instance) => (
                <button
                  key={instance.id}
                  type="button"
                  className="oc-recent"
                  onClick={() => {
                    focusInstance(instance.id);
                    navigate("versions");
                  }}
                >
                  <VersionBanner
                    className="oc-recent-banner"
                    versionId={instance.versionId}
                    loader={instance.loader}
                    seed={instance.id}
                  />
                  <span className="oc-recent-shade" />
                  <span className="oc-recent-text">
                    <strong>{titleOf(instance)}</strong>
                    <small>
                      {cleanVersionLabel(instance.versionId)}
                      {instance.loader === "fabric" ? " · Fabric" : ""}
                      {instance.lastPlayed ? ` · ${relativeDate(instance.lastPlayed)}` : ""}
                    </small>
                  </span>
                  <span className="oc-recent-play">
                    <Icon name="play" size={16} />
                  </span>
                </button>
              ))}
              <button type="button" className="oc-other" onClick={() => navigate("versions")}>
                <BrandMark size={28} />
                <span>Other versions</span>
                <Icon name="chevron" size={18} />
              </button>
            </div>
          ) : null}
        </div>
      </section>
    </div>
  );
}
