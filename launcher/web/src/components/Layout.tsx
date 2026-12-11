import { useEffect, useRef, useState, type ReactNode } from "react";
import { SkinHead } from "./SkinHead";
import { sheetForAccount } from "../lib/cosmetics";
import { useBridge } from "../lib/bridgeStore";
import { useOnline, type Route } from "../lib/hooks";
import { resolveActive, useView } from "../lib/store";
import { initials } from "../lib/format";
import { subscribeSocial } from "../lib/social";
import { Icon } from "./Icons";
import { BrandMark, Wordmark } from "./Logo";
import { FriendsPanel } from "./FriendsPanel";
import { NotificationsPanel } from "./NotificationsPanel";
import { useNotifications } from "../lib/notifications";
import { usePlusSocial } from "../lib/plus";
import { Chip } from "./ui";

const NAV: { route: Route; label: string }[] = [
  { route: "home", label: "Home" },
  { route: "client", label: "Client" },
  { route: "versions", label: "Versions" },
  { route: "browse", label: "Browse" },
  { route: "wardrobe", label: "Wardrobe" },
];

/**
 * The profile picture is the player's own head: the face cut out of the skin
 * sheet the Wardrobe is using, so the logo always matches the character.
 */
export function AccountAvatar({ size = 30 }: { size?: number }) {
  const view = useView();
  const active = resolveActive(view);
  // A skin picked in the Wardrobe has to reach the navbar too, not a route change.
  const [, setTick] = useState(0);
  useEffect(() => subscribeSocial(() => setTick((value) => value + 1)), []);

  return (
    <span className={`oc-avatar ${active?.kind === "microsoft" ? "is-ms" : "is-offline"}`} style={{ width: size, height: size }}>
      <SkinHead sheet={sheetForAccount(active)} size={size} label={active?.name ?? "?"} />
    </span>
  );
}

function ControlCenter({
  navigate,
  close,
  onFriends,
  onNotifications,
  unread,
}: {
  navigate: (route: Route) => void;
  close: () => void;
  onFriends: () => void;
  onNotifications: () => void;
  unread: number;
}) {
  const view = useView();
  const active = resolveActive(view);
  const { health, status } = useBridge();

  const go = (route: Route) => {
    close();
    navigate(route);
  };

  return (
    <div className="oc-popup" role="dialog" aria-label="Control center">
      <button type="button" className="oc-popup-account" onClick={() => go("accounts")}>
        <AccountAvatar size={40} />
        <span className="oc-popup-account-text">
          <strong>{active?.name ?? "Not signed in"}</strong>
          <small>
            {active?.kind === "microsoft"
              ? "Microsoft account"
              : active
                ? "Offline account"
                : "Add an account to play"}
          </small>
        </span>
        <span className="oc-popup-switch">
          {active ? "Manage" : "Sign in"}
          <Icon name="chevron" size={14} />
        </span>
      </button>

      <div className="oc-popup-divider" />

      <button type="button" className="oc-popup-row" onClick={() => go("accounts")}>
        <Icon name="user" size={19} />
        <span>Accounts</span>
        <Icon name="chevron" size={15} />
      </button>
      <button type="button" className="oc-popup-row" onClick={() => go("settings")}>
        <Icon name="settings" size={19} />
        <span>Settings</span>
        <Icon name="chevron" size={15} />
      </button>
      <button type="button" className="oc-popup-row" onClick={onFriends}>
        <Icon name="users" size={19} />
        <span>Friends</span>
        <Icon name="chevron" size={15} />
      </button>
      <button type="button" className="oc-popup-row" onClick={onNotifications}>
        <Icon name="bell" size={19} />
        <span>Notifications</span>
        {unread > 0 ? <span className="oc-popup-count">{unread > 99 ? "99+" : unread}</span> : null}
        <Icon name="chevron" size={15} />
      </button>
      <button
        type="button"
        className="oc-popup-row"
        onClick={() => {
          close();
          window.dispatchEvent(new Event("oneclient:menu"));
        }}
      >
        <Icon name="cube" size={19} />
        <span>Client menu</span>
        <kbd className="oc-popup-key">R Shift</kbd>
      </button>

      <div className="oc-popup-divider" />

      <div className="oc-popup-status">
        <span className={`oc-status-dot is-${status}`} />
        <span>
          {status === "online"
            ? `OneClient bridge ${health?.version ?? ""}`.trim()
            : status === "connecting"
              ? "Checking the local bridge"
              : "Bridge offline — Java Edition needs it"}
        </span>
      </div>
      <div className="oc-popup-foot">
        <span>OneClient</span>
        <span>{health?.version ?? "browser port"}</span>
      </div>
    </div>
  );
}

export function Layout({
  route,
  navigate,
  title,
  subtitle,
  children,
}: {
  route: Route;
  navigate: (route: Route) => void;
  title: string;
  subtitle?: string;
  children: ReactNode;
}) {
  const { status } = useBridge();
  const online = useOnline();
  const view = useView();
  const active = resolveActive(view);
  // Plus belongs to the signed-in Microsoft account only. An offline session
  // must not receive another saved account's friend requests.
  const microsoft = active?.kind === "microsoft" ? active : null;
  const notifications = useNotifications();
  const unread = notifications.reduce((total, item) => total + (item.read ? 0 : 1), 0);
  // Kept mounted here so Plus polling and incoming friend-request notices do
  // not stop when the Friends panel is closed.
  usePlusSocial(microsoft);
  const [menu, setMenu] = useState(false);
  const [panel, setPanel] = useState<"friends" | "notifications" | null>(null);
  const [scrolled, setScrolled] = useState(false);
  const popup = useRef<HTMLDivElement>(null);
  const people = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setMenu(false);
    setPanel(null);
  }, [route]);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  useEffect(() => {
    if (!menu) return;
    const onPointer = (event: MouseEvent) => {
      if (popup.current && !popup.current.contains(event.target as Node)) setMenu(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMenu(false);
    };
    window.addEventListener("mousedown", onPointer);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", onPointer);
      window.removeEventListener("keydown", onKey);
    };
  }, [menu]);

  useEffect(() => {
    if (!panel) return;
    const onPointer = (event: MouseEvent) => {
      if (people.current && !people.current.contains(event.target as Node)) setPanel(null);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setPanel(null);
    };
    window.addEventListener("mousedown", onPointer);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", onPointer);
      window.removeEventListener("keydown", onKey);
    };
  }, [panel]);

  const togglePanel = (next: "friends" | "notifications") => {
    setMenu(false);
    setPanel((current) => (current === next ? null : next));
  };

  const home = route === "home";

  return (
    <div className={`app oc-app ${home ? "is-home" : ""}`}>
      <header className={`oc-nav ${home ? "is-art" : ""} ${scrolled ? "is-scrolled" : ""}`}>
        <div className="oc-nav-side">
          <button type="button" className="oc-brand" onClick={() => navigate("home")} aria-label="OneClient home">
            <BrandMark size={32} />
            <Wordmark />
          </button>
        </div>

        <nav className="oc-nav-links" aria-label="OneClient sections">
          {NAV.map((item) => (
            <button
              key={item.route}
              type="button"
              className={`oc-nav-link ${route === item.route ? "is-active" : ""}`}
              onClick={() => navigate(item.route)}
              aria-current={route === item.route ? "page" : undefined}
            >
              {item.label}
            </button>
          ))}
        </nav>

        <div className="oc-nav-side is-end">
          {!online ? (
            <span className="oc-nav-note" title="No internet connection">
              <Icon name="wifioff" size={15} />
            </span>
          ) : null}
          {status !== "online" ? (
            <span className={`oc-nav-bridge is-${status}`} title={`Local bridge ${status}`}>
              <span className={`oc-status-dot is-${status}`} />
              <span>{status === "connecting" ? "Checking" : "Bridge offline"}</span>
            </span>
          ) : null}
          <div className="oc-nav-people" ref={people}>
            <button
              type="button"
              className={`oc-nav-icon ${panel === "friends" ? "is-open" : ""}`}
              onClick={() => togglePanel("friends")}
              aria-haspopup="dialog"
              aria-expanded={panel === "friends"}
              aria-label="Friends"
              title="Friends"
            >
              <Icon name="users" size={19} />
            </button>
            <button
              type="button"
              className={`oc-nav-icon ${panel === "notifications" ? "is-open" : ""}`}
              onClick={() => togglePanel("notifications")}
              aria-haspopup="dialog"
              aria-expanded={panel === "notifications"}
              aria-label={unread ? `Notifications, ${unread} unread` : "Notifications"}
              title="Notifications"
            >
              <Icon name="bell" size={19} />
              {unread > 0 ? <span className="oc-nav-badge">{unread > 9 ? "9+" : unread}</span> : null}
            </button>
            {panel === "friends" ? (
              <FriendsPanel
                account={active}
                onClose={() => setPanel(null)}
                onAccounts={() => {
                  setPanel(null);
                  navigate("accounts");
                }}
              />
            ) : null}
            {panel === "notifications" ? (
              <NotificationsPanel onClose={() => setPanel(null)} />
            ) : null}
          </div>
          <div className="oc-account-wrap" ref={popup}>
            <button
              type="button"
              className={`oc-account-btn ${menu ? "is-open" : ""}`}
              onClick={() => {
                setPanel(null);
                setMenu((open) => !open);
              }}
              aria-haspopup="dialog"
              aria-expanded={menu}
              aria-label={`Control center${active ? `, ${active.name}, ${active.kind === "microsoft" ? "Microsoft account" : "Offline account"}` : ""}`}
              title="Control center"
            >
              <span className="oc-account-avatar">
                <AccountAvatar size={30} />
                <span className="oc-account-gear">
                  <Icon name="settings" size={11} />
                </span>
              </span>
              <span className="oc-account-id">
                <strong>{active?.name ?? "Add account"}</strong>
                <small>
                  {active?.kind === "microsoft" ? "Microsoft" : active ? "Offline" : "No account"}
                </small>
              </span>
            </button>
            {menu ? (
              <ControlCenter
                navigate={navigate}
                close={() => setMenu(false)}
                onFriends={() => {
                  setMenu(false);
                  setPanel("friends");
                }}
                onNotifications={() => {
                  setMenu(false);
                  setPanel("notifications");
                }}
                unread={unread}
              />
            ) : null}
          </div>
        </div>
      </header>

      {home ? (
        children
      ) : (
        <main className="oc-page" key={route}>
          <header className="oc-page-head">
            <div>
              <h1>{title}</h1>
              {subtitle ? <p>{subtitle}</p> : null}
            </div>
          </header>
          <div className="oc-page-body">{children}</div>
        </main>
      )}
    </div>
  );
}
