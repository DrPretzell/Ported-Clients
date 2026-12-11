import { useEffect, useMemo, useRef, useState } from "react";
import { AccountAvatar } from "./Layout";
import { Icon, type IconName } from "./Icons";
import { useBridge } from "../lib/bridgeStore";
import type { Route } from "../lib/hooks";
import { resolveActive, useView } from "../lib/store";
import { readClientSettings, saveClientSettings, subscribeSocial, type ClientSettings } from "../lib/social";
import { isMenuShortcut, isTypingTarget } from "../lib/shortcuts";

/**
 * The launcher-side client menu, opened with Right Shift or the control centre.
 * Mods live in Versions and in game; this browser port has no Friends page, so
 * the menu is limited to the settings that belong to the launcher itself.
 */
const SECTIONS: Array<{ id: string; label: string; icon: IconName; note?: string }> = [
  { id: "profiles", label: "Profiles", icon: "user" },
  { id: "keybinds", label: "Keybinds", icon: "terminal" },
  { id: "screenshots", label: "Screenshots", icon: "copy", note: "In game" },
  { id: "cosmetics", label: "Cosmetics", icon: "layer" },
  { id: "general", label: "General", icon: "settings" },
  { id: "lobby", label: "Lobby", icon: "globe", note: "In game" },
  { id: "mainmenu", label: "Main menu", icon: "home", note: "In game" },
  { id: "party", label: "Party", icon: "user", note: "In game" },
  { id: "hud", label: "Edit HUD", icon: "expand", note: "In game" },
  { id: "pause", label: "Pause screen", icon: "stop", note: "In game" },
];

const TABS = ["All", "Client", "Skins", "Display", "Other"] as const;

interface Card {
  id: string;
  label: string;
  blurb: string;
  icon: IconName;
  tab: (typeof TABS)[number];
  kind: "link" | "toggle";
  route?: Route;
  section?: string;
  toggle?: keyof ClientSettings;
}

const CARDS: Card[] = [
  { id: "wardrobe", label: "Wardrobe", blurb: "Body, cape and 3D preview", icon: "layer", tab: "Skins", kind: "link", route: "wardrobe" },
  { id: "store", label: "Cosmetics Store", blurb: "Every cape, free", icon: "spark", tab: "Skins", kind: "link", route: "wardrobe" },
  { id: "apps", label: "Instances", blurb: "Versions and launchers", icon: "cube", tab: "Client", kind: "link", route: "versions" },
  { id: "accounts", label: "Accounts", blurb: "Microsoft and offline", icon: "user", tab: "Client", kind: "link", route: "accounts" },
  { id: "settings", label: "Settings", blurb: "Java, memory, storage", icon: "settings", tab: "Client", kind: "link", route: "settings" },
  { id: "spin", label: "3D Spin", blurb: "Turn the model on its own", icon: "refresh", tab: "Display", kind: "toggle", toggle: "spin" },
  { id: "keybinds", label: "Keybinds", blurb: "Right Shift opens this menu", icon: "terminal", tab: "Other", kind: "link", section: "keybinds" },
  { id: "java", label: "Java Runtime", blurb: "One runtime per version", icon: "memory", tab: "Display", kind: "link", route: "versions" },
];

export function ClientMenu({ navigate }: { navigate: (route: Route) => void }) {
  const view = useView();
  const account = resolveActive(view);
  const { health } = useBridge();
  const [open, setOpen] = useState(false);
  const [section, setSection] = useState("profiles");
  const [tab, setTab] = useState<(typeof TABS)[number]>("All");
  const [query, setQuery] = useState("");
  const [settings, setSettings] = useState(readClientSettings);
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => subscribeSocial(() => setSettings(readClientSettings())), []);

  useEffect(() => {
    // The control centre opens the same menu with a click, for keyboards that
    // cannot send Right Shift and for touch.
    const onOpen = () => setOpen((value) => !value);
    window.addEventListener("oneclient:menu", onOpen);
    return () => window.removeEventListener("oneclient:menu", onOpen);
  }, []);

  useEffect(() => {
    if (!open) return;
    const previous = document.activeElement as HTMLElement | null;
    closeRef.current?.focus();
    const node = dialogRef.current;
    // A dialog that cannot be tabbed through is a keyboard trap, so keep Tab
    // inside it and give focus back when it closes.
    const onTab = (event: KeyboardEvent) => {
      if (event.key !== "Tab" || !node) return;
      const focusable = Array.from(
        node.querySelectorAll<HTMLElement>('button:not([disabled]), a[href], input, select, textarea, [tabindex]:not([tabindex="-1"])'),
      ).filter((element) => element.offsetParent !== null || element === document.activeElement);
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    node?.addEventListener("keydown", onTab);
    return () => {
      node?.removeEventListener("keydown", onTab);
      previous?.focus?.();
    };
  }, [open]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (isMenuShortcut(event)) {
        if (isTypingTarget(event.target)) return;
        event.preventDefault();
        setOpen((value) => !value);
        return;
      }
      if (event.key === "Escape") setOpen(false);
    };
    // Capture on the document: a page-level handler that stops propagation
    // must not swallow the shortcut, and the menu still works after a click on
    // any control.
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  }, []);

  const cards = useMemo(() => {
    const text = query.trim().toLowerCase();
    return CARDS.filter(
      (card) =>
        (tab === "All" || card.tab === tab) &&
        (!text || `${card.label} ${card.blurb}`.toLowerCase().includes(text)),
    );
  }, [query, tab]);

  if (!open) return null;

  const toggle = (key: keyof ClientSettings) => {
    const next = saveClientSettings({ [key]: !settings[key] } as Partial<ClientSettings>);
    setSettings(next);
  };

  return (
    <div className="oc-menu" role="dialog" aria-modal="true" aria-label="OneClient menu" ref={dialogRef}>
      <div className="oc-menu-frame">
        <aside className="oc-menu-side">
          <div className="oc-menu-brand">
            <span>ONECLIENT</span>
            <small>Browser client</small>
          </div>
          <span className="oc-menu-side-label">Client</span>
          {SECTIONS.slice(0, 3).map((entry) => (
            <button
              key={entry.id}
              type="button"
              className={`oc-menu-side-item ${section === entry.id ? "is-active" : ""}`}
              onClick={() => {
                setSection(entry.id);
                setTab("All");
                setQuery("");
              }}
            >
              <Icon name={entry.icon} size={16} />
              {entry.label}
              {entry.note ? <em>{entry.note}</em> : null}
            </button>
          ))}
          <span className="oc-menu-side-label">OneClient</span>
          {SECTIONS.slice(3).map((entry) => (
            <button
              key={entry.id}
              type="button"
              className={`oc-menu-side-item ${section === entry.id ? "is-active" : ""}`}
              onClick={() => {
                setSection(entry.id);
                setTab("All");
                setQuery("");
              }}
            >
              <Icon name={entry.icon} size={16} />
              {entry.label}
              {entry.note ? <em>{entry.note}</em> : null}
            </button>
          ))}
          <div className="oc-menu-account">
            <AccountAvatar size={30} />
            <span>
              <strong>{account?.name ?? "Not signed in"}</strong>
              <small>{account?.kind === "microsoft" ? "Microsoft" : account ? "Offline" : "No account"}</small>
            </span>
          </div>
        </aside>

        <section className="oc-menu-main">
          <header className="oc-menu-head">
            <h2>{SECTIONS.find((entry) => entry.id === section)?.label ?? "Profiles"}</h2>
            <div className="oc-menu-search">
              <Icon name="search" size={15} />
              <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search" aria-label="Search the client menu" />
            </div>
            <button type="button" className="oc-menu-close" onClick={() => setOpen(false)} aria-label="Close menu" ref={closeRef}>
              <Icon name="x" size={18} />
            </button>
          </header>

          <div className="oc-menu-tabs">
            {TABS.map((entry) => (
              <button
                key={entry}
                type="button"
                className={`oc-menu-tab ${tab === entry ? "is-active" : ""}`}
                onClick={() => {
                  setTab(entry);
                  setQuery("");
                }}
              >
                {entry}
              </button>
            ))}
          </div>

          {section === "keybinds" ? (
            <div className="oc-menu-note">
              <p>
                <kbd>Right Shift</kbd> opens this launcher menu anywhere in the tab. <kbd>Esc</kbd> closes it. The game
                window keeps its own keybinds, and the in-game Mods screen is the game's own menu.
              </p>
            </div>
          ) : null}

          {section === "profiles" ? (
            <div className="oc-menu-note">
              <p>
                Signed in as <strong>{account?.name ?? "nobody"}</strong>. Sign out in Accounts to switch profiles —
                every instance keeps its own look, memory and Java runtime.
              </p>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => { setOpen(false); navigate("accounts"); }}>
                <Icon name="user" size={14} /> Manage accounts
              </button>
            </div>
          ) : null}

          {["lobby", "party", "hud", "mainmenu", "pause", "screenshots"].includes(section) ? (
            <div className="oc-menu-note">
              <p>
                {SECTIONS.find((entry) => entry.id === section)?.label} lives inside a running Minecraft window, so
                there is nothing to draw in the tab. The browser menu stays open beside the game.
              </p>
            </div>
          ) : null}

          {section === "cosmetics" ? (
            <div className="oc-menu-note">
              <p>Every cape is free and applies in game on Fabric instances. Pick one in the Wardrobe.</p>
              <button type="button" className="btn btn-primary btn-sm" onClick={() => { setOpen(false); navigate("wardrobe"); }}>
                <Icon name="layer" size={14} /> Open Wardrobe
              </button>
            </div>
          ) : null}

          {section === "general" ? (
            <div className="oc-menu-note">
              <p>
                Memory, Java runtime and offline behaviour live in Settings. OneClient bridge {health?.version ?? ""} is
                {" "}
                {health ? "connected" : "offline"}.
              </p>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => { setOpen(false); navigate("settings"); }}>
                <Icon name="settings" size={14} /> Open settings
              </button>
            </div>
          ) : null}

          {query.trim() && cards.length === 0 ? (
            <p className="oc-menu-empty">No menu option matches “{query.trim()}”.</p>
          ) : null}

          <div className="oc-menu-grid">
            {cards.map((card) => {
              const enabled = card.kind === "toggle" && card.toggle ? settings[card.toggle] : true;
              return (
                <button
                  key={card.id}
                  type="button"
                  className={`oc-menu-card ${enabled ? "is-on" : ""}`}
                  title={`${card.label} — ${card.blurb}`}
                  onClick={() => {
                    if (card.kind === "toggle" && card.toggle) {
                      toggle(card.toggle);
                      return;
                    }
                    if (card.section) {
                      setSection(card.section);
                      setTab("All");
                      setQuery("");
                      return;
                    }
                    setOpen(false);
                    if (card.route) navigate(card.route);
                  }}
                >
                  <span className="oc-menu-card-icon">
                    <Icon name={card.icon} size={24} />
                  </span>
                  <span className="oc-menu-card-body">
                    <strong>{card.label}</strong>
                    <small>{card.blurb}</small>
                  </span>
                  <span className={`oc-menu-card-state ${enabled ? "is-on" : ""}`}>
                    {card.kind === "toggle" ? (enabled ? "On" : "Off") : card.section ? "Show" : "Open"}
                  </span>
                </button>
              );
            })}
          </div>
        </section>
      </div>
    </div>
  );
}
