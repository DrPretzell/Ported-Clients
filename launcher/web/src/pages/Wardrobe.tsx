import { useMemo, useRef, useState } from "react";
import { AccountAvatar } from "../components/Layout";
import { Icon } from "../components/Icons";
import { SkinHead } from "../components/SkinHead";
import { SkinStage } from "../components/SkinStage";
import { toast } from "../components/ui";
import {
  CAPES,
  SKINS,
  capeTexture,
  readWardrobe,
  saveWardrobe,
  skinSheet,
  type SkinChoice,
} from "../lib/cosmetics";
import type { Route } from "../lib/hooks";
import { resolveActive, useView } from "../lib/store";
import {
  FEATURED_SKINS,
  STORE_BUNDLES,
  cacheSheet,
  headUrlForName,
  readCustomSkin,
  saveCustomSkin,
  skinUrlForName,
  type CustomSkin,
} from "../lib/skins";
import { useClientSettings } from "../lib/social";

const STORE_KEY = "oneclient.store.v1";

function readOwned(): string[] {
  try {
    const value = JSON.parse(localStorage.getItem(STORE_KEY) ?? "[]");
    return Array.isArray(value) ? value.filter((entry) => typeof entry === "string") : [];
  } catch {
    return [];
  }
}

export function WardrobePage({ navigate }: { navigate: (route: Route) => void }) {
  const view = useView();
  const account = resolveActive(view);
  const [selection, setSelection] = useState(readWardrobe);
  const [custom, setCustom] = useState<CustomSkin | null>(readCustomSkin);
  const [query, setQuery] = useState("");
  const [searched, setSearched] = useState<string | null>(null);
  const [owned, setOwned] = useState<string[]>(readOwned);
  const [remoteFailed, setRemoteFailed] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);
  const wearToken = useRef(0);
  const spin = useClientSettings().spin;

  const choice = selection.skin;
  const cape = selection.cape;
  const microsoft = account?.kind === "microsoft";

  const activeCape = useMemo(() => CAPES.find((entry) => entry.id === cape) ?? CAPES[0], [cape]);
  const sheet =
    choice === "custom" && custom
      ? custom.url
      : microsoft && !remoteFailed
        ? `https://mc-heads.net/skin/${encodeURIComponent(account.uuid)}`
        : skinSheet(choice === "alex" ? "alex" : "steve");

  const chooseSkin = (next: SkinChoice) => {
    if (next === "custom" && !custom) {
      // Nothing to wear yet: send the player to the picker instead of storing
      // a choice that would silently show Steve.
      searchRef.current?.focus();
      searchRef.current?.scrollIntoView({ block: "center", behavior: "smooth" });
      return;
    }
    setSelection((current) => ({ ...current, skin: next }));
    setRemoteFailed(false);
    saveWardrobe({ skin: next });
    toast(`Skin updated · ${next === "custom" ? custom?.name ?? "Custom skin" : `${next === "alex" ? "Alex" : "Steve"} body`}`, "success");
  };

  const chooseCape = (next: string) => {
    setSelection((current) => ({ ...current, cape: next }));
    saveWardrobe({ cape: next });
    const label = CAPES.find((entry) => entry.id === next)?.label ?? next;
    toast(`Cape equipped · ${label}`, "success");
  };

  const wearName = async (name: string) => {
    const clean = name.trim();
    if (!clean) return;
    // Two quick searches can finish out of order; only the last one may win.
    const token = ++wearToken.current;
    const remote = skinUrlForName(clean);
    const next: CustomSkin = { name: clean, url: remote, kind: "name" };
    saveCustomSkin(next);
    setCustom(next);
    setSelection((current) => ({ ...current, skin: "custom" }));
    saveWardrobe({ skin: "custom" });
    setSearched(clean);
    toast(`Skin equipped · ${clean}'s skin from Minecraft`, "success");
    // Keep the sheet itself, not just its URL: a launch with no network then
    // still writes the right skin instead of falling back to Steve.
    const cached = await cacheSheet(remote);
    if (cached === remote || token !== wearToken.current) return;
    const stored: CustomSkin = { ...next, url: cached };
    saveCustomSkin(stored);
    setCustom(stored);
  };

  const upload = (file: File | null) => {
    if (!file) return;
    if (!/image\/png/i.test(file.type)) {
      toast("A skin has to be a PNG file.", "error");
      return;
    }
    if (file.size > 512 * 1024) {
      toast("That skin file is over 512 KB.", "error");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const url = String(reader.result ?? "");
      if (!url.startsWith("data:image/png;base64,")) return;
      // The bridge refuses anything but 64x64 or 64x32 at launch; say so now
      // rather than letting the game quietly show Steve.
      const probe = new Image();
      probe.onload = () => {
        if (probe.naturalWidth !== 64 || (probe.naturalHeight !== 64 && probe.naturalHeight !== 32)) {
          toast("A skin sheet has to be 64×64 or 64×32.", "error");
          return;
        }
        const next: CustomSkin = { name: file.name.replace(/\.png$/i, "") || "Uploaded skin", url, kind: "upload" };
        saveCustomSkin(next);
        setCustom(next);
        setSelection((current) => ({ ...current, skin: "custom" }));
        saveWardrobe({ skin: "custom" });
        toast(`Skin uploaded · ${next.name}`, "success");
      };
      probe.onerror = () => toast("That image could not be read.", "error");
      probe.src = url;
    };
    reader.readAsDataURL(file);
  };

  const claim = (bundleId: string, capes: string[]) => {
    const next = owned.includes(bundleId) ? owned : [...owned, bundleId];
    setOwned(next);
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify(next));
    } catch {
      // Ownership is cosmetic; the capes are free either way.
    }
    chooseCape(capes[0]);
    toast(`Bundle claimed · ${STORE_BUNDLES.find((entry) => entry.id === bundleId)?.name ?? bundleId}`, "success");
  };

  return (
    <div className="oc-wardrobe">
      <section className="oc-skin-card">
        <SkinStage
          skin={sheet}
          cape={cape === "none" ? null : capeTexture(cape)}
          slim={choice === "alex"}
          spin={spin}
          hint="Drag to turn · spins on its own"
          className="oc-wardrobe-stage"
        />
        {microsoft && !remoteFailed ? (
          <img src={sheet} alt="" className="oc3d-probe" onError={() => setRemoteFailed(true)} />
        ) : null}

        <div className="oc-skin-info">
          <span className="oc-active-kicker">{account ? (microsoft ? "ACTIVE ACCOUNT" : "OFFLINE ACCOUNT") : "NO ACCOUNT"}</span>
          <h2>{account?.name ?? "Wardrobe"}</h2>
          <p>
            {choice === "custom" && custom
              ? `Wearing ${custom.name}, with the ${activeCape.label} cape. The sheet is written into the instance when you press Play.`
              : microsoft
                ? `Showing ${choice === "alex" ? "the slim" : "the classic"} model with the ${activeCape.label} cape. Both are applied in game on Fabric instances.`
                : account
                  ? `Free ${choice === "alex" ? "Alex" : "Steve"} look with the ${activeCape.label} cape. Pick a cape below and it appears on your character the next time you play.`
                  : "Add an account to play. The Wardrobe already works: pick a body and a cape and they follow you into the game."}
          </p>

          <div className="oc-wardrobe-chips">
            <span className="oc-wardrobe-chip">
              <Icon name="cube" size={13} /> Third-person 3D
            </span>
            <span className="oc-wardrobe-chip">
              <Icon name="spark" size={13} /> {CAPES.length - 1} capes
            </span>
            <span className="oc-wardrobe-chip">
              <Icon name="check" size={13} /> Free, forever
            </span>
          </div>

          <div className="oc-skin-actions">
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => navigate("accounts")}>
              <Icon name="user" size={14} /> {account ? "Switch account" : "Add account"}
            </button>
          </div>

          <div className="oc-skin-choice">
            <span>Body</span>
            <div>
              {SKINS.map((entry) => (
                <button
                  key={entry.id}
                  type="button"
                  className={`btn btn-sm ${choice === entry.id ? "btn-primary" : "btn-secondary"}`}
                  onClick={() => chooseSkin(entry.id)}
                  aria-pressed={choice === entry.id}
                  title={entry.id === "custom" && !custom ? "Search or upload a skin below" : undefined}
                >
                  {entry.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      </section>

      <section className="oc-wardrobe-side">
        <div className="oc-panel">
          <header className="oc-panel-head">
            <h3>Account</h3>
          </header>
          <div className="oc-wardrobe-account">
            <AccountAvatar size={38} />
            <div>
              <strong>{account?.name ?? "Not signed in"}</strong>
              <small>{microsoft ? "Microsoft account" : account ? "Offline account" : "—"}</small>
            </div>
          </div>
        </div>

        <div className="oc-panel">
          <header className="oc-panel-head">
            <h3>Search a skin</h3>
            <span className="oc-offline-chip">Minecraft</span>
          </header>
          <p className="oc-panel-copy">
            Type any Minecraft username and wear the skin NameMC indexes for it. OneClient keeps the sheet, so the
            look and the instance still match with no network.
          </p>
          <form
            className="oc-skin-search"
            onSubmit={(event) => {
              event.preventDefault();
              wearName(query);
            }}
          >
            <input ref={searchRef} value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Username, e.g. Notch" aria-label="Minecraft username" />
            <button type="submit" className="btn btn-primary btn-sm">
              <Icon name="search" size={14} /> Find
            </button>
          </form>
          <div className="oc-skin-results">
            {(searched ? [searched, ...FEATURED_SKINS.filter((name) => name !== searched)] : FEATURED_SKINS).slice(0, 6).map((name) => (
              <button key={name} type="button" className="oc-skin-result" onClick={() => wearName(name)} title={`Wear ${name}'s skin`}>
                <img src={headUrlForName(name, 64)} alt="" loading="lazy" />
                <span>{name}</span>
              </button>
            ))}
          </div>
          <div className="oc-skin-upload">
            <label className="btn btn-secondary btn-sm">
              <Icon name="upload" size={14} /> Upload a PNG
              <input type="file" accept="image/png" hidden onChange={(event) => { upload(event.target.files?.[0] ?? null); event.currentTarget.value = ""; }} />
            </label>
            {custom ? (
              <span className="oc-skin-current">
                {custom.kind === "upload" ? "Uploaded" : "Wearing"}: <strong>{custom.name}</strong>
                <button
                  type="button"
                  className="oc-hub-remove"
                  aria-label="Remove custom skin"
                  onClick={() => {
                    saveCustomSkin(null);
                    setCustom(null);
                    setSelection((current) => ({ ...current, skin: "steve" }));
                    saveWardrobe({ skin: "steve" });
                  }}
                >
                  <Icon name="x" size={13} />
                </button>
              </span>
            ) : null}
          </div>
        </div>

        <div className="oc-panel">
          <header className="oc-panel-head">
            <h3>Capes</h3>
            <span className="oc-offline-chip">Free</span>
          </header>
          <p className="oc-panel-copy">
            Every cape in the catalogue, no purchase and no Mojang cape needed. The choice is written into the
            instance when you press Play, so it shows up in game.
          </p>
          <div className="oc-cape-grid">
            {CAPES.map((entry) => (
              <button
                key={entry.id}
                type="button"
                className={`oc-cape-choice ${cape === entry.id ? "is-active" : ""}`}
                onClick={() => chooseCape(entry.id)}
                aria-pressed={cape === entry.id}
                title={entry.label}
              >
                {entry.id === "none" ? (
                  <span className="oc-cape-swatch is-none" aria-hidden="true" />
                ) : (
                  <span
                    className="oc-cape-swatch"
                    aria-hidden="true"
                    style={{
                      backgroundImage: `url(${capeTexture(entry.id)})`,
                      backgroundSize: "256px 128px",
                      backgroundPosition: "-4px -4px",
                    }}
                  />
                )}
                <span className="oc-cape-label">{entry.label}</span>
              </button>
            ))}
          </div>
        </div>

        <div className="oc-panel oc-store">
          <header className="oc-panel-head">
            <h3>Cosmetics store</h3>
          </header>
          <p className="oc-panel-copy">
            OneClient's cosmetic bundles. Everything here is free while the client is in beta: claim a bundle and its
            capes are yours on every instance.
          </p>
          {STORE_BUNDLES.map((bundle) => {
            const isOwned = owned.includes(bundle.id);
            return (
              <div key={bundle.id} className="oc-store-card" style={{ ["--store-accent" as string]: bundle.accent }}>
                <span className="oc-store-price">{isOwned ? "Owned" : "Free"}</span>
                <div className="oc-store-swatches">
                  {bundle.capes.slice(0, 4).map((id) => (
                    <span
                      key={id}
                      className="oc-store-swatch"
                      style={{
                        backgroundImage: `url(${capeTexture(id)})`,
                        backgroundSize: "192px 96px",
                        backgroundPosition: "-3px -3px",
                      }}
                    />
                  ))}
                </div>
                <div className="oc-store-text">
                  <strong>{bundle.name}</strong>
                  <small>{bundle.blurb}</small>
                </div>
                <button
                  type="button"
                  className={`btn btn-sm ${isOwned ? "btn-secondary" : "btn-primary"}`}
                  onClick={() => claim(bundle.id, bundle.capes)}
                >
                  {isOwned ? (
                    <>
                      <Icon name="check" size={13} /> Owned
                    </>
                  ) : (
                    "Claim free"
                  )}
                </button>
              </div>
            );
          })}
        </div>

        <div className="oc-panel">
          <header className="oc-panel-head">
            <h3>In game</h3>
          </header>
          <p className="oc-panel-copy">
            The body works on every instance: vanilla versions swap in the chosen skin through a resource pack.
            Capes need Fabric, because only a client mod can draw one on an offline profile — enable Fabric on the
            instance in Versions and the cape comes with it.
          </p>
          <div className="oc-skin-head-row">
            <SkinHead sheet={sheet} size={32} label={account?.name} />
            <span className="oc-panel-copy">This head is your profile picture across OneClient.</span>
          </div>
        </div>
      </section>
    </div>
  );
}
