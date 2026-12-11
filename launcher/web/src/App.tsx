import { useEffect, useRef } from "react";
import { AuthScreen } from "./components/AuthScreen";
import { ClientMenu } from "./components/ClientMenu";
import { Layout } from "./components/Layout";
import { ToastHost, toast } from "./components/ui";
import { bridge } from "./lib/bridge";
import { refreshHealth, useBridge } from "./lib/bridgeStore";
import { useHashRoute, type Route } from "./lib/hooks";
import { mergeDiscoveredInstances, resolveActive, useView } from "./lib/store";
import { AccountsPage } from "./pages/Accounts";
import { BrowsePage } from "./pages/Browse";
import { ClientPage } from "./pages/Client";
import { HomePage } from "./pages/Home";
import { JavaEditionPage } from "./pages/JavaEdition";
import { SettingsPage } from "./pages/Settings";
import { WardrobePage } from "./pages/Wardrobe";

// One-time imports are per browser profile. Remembering that they happened is
// what stops a version the player deleted (or an account they changed) from
// being adopted again on the next reload.
const DISCOVERED_KEY = "oneclient.discovered.v1";

function hasFlag(key: string): boolean {
  try {
    return localStorage.getItem(key) === "1";
  } catch {
    return true;
  }
}

function setFlag(key: string) {
  try {
    localStorage.setItem(key, "1");
  } catch {
    // Storage can be blocked; adopting again next time is harmless.
  }
}

const TITLES: Record<Route, { title: string; subtitle: string }> = {
  home: { title: "", subtitle: "" },
  client: { title: "Client", subtitle: "Minecraft in the browser, opened from this launcher." },
  versions: { title: "Versions", subtitle: "Every version installed on this computer." },
  browse: { title: "Browse", subtitle: "Find mods for your versions." },
  wardrobe: { title: "Wardrobe", subtitle: "The skin your account plays with." },
  accounts: { title: "Accounts", subtitle: "Microsoft and offline profiles, kept separate." },
  settings: { title: "Settings", subtitle: "Java, memory, storage and offline behaviour." },
};

export function App() {
  const [route, navigate] = useHashRoute();
  const view = useView();
  const { status } = useBridge();
  const meta = TITLES[route];

  useEffect(() => {
    refreshHealth();
    const timer = window.setInterval(() => refreshHealth(), 30_000);
    const onOnline = () => refreshHealth();
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOnline);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOnline);
    };
  }, []);

  useEffect(() => {
    document.documentElement.dataset.reduceMotion = view.state.settings.reduceMotion ? "true" : "false";
  }, [view.state.settings.reduceMotion]);

  // A browser profile that has never seen this bridge starts empty, while the
  // game files sit on disk. Adopt them once so the tab the browser opens is the
  // same client, not a blank install.
  const hydrated = useRef(false);
  useEffect(() => {
    if (hydrated.current || status !== "online") return;
    if (view.state.instances.length) {
      setFlag(DISCOVERED_KEY);
      return;
    }
    if (hasFlag(DISCOVERED_KEY)) return;
    hydrated.current = true;
    bridge
      .instances()
      .then(({ instances }) => {
        if (!instances.length) return;
        setFlag(DISCOVERED_KEY);
        const added = mergeDiscoveredInstances(instances);
        if (added) toast(`Found ${added} installed version${added === 1 ? "" : "s"} on this computer`, "info");
      })
      .catch(() => {
        // The bridge may still be starting; a later online status retries.
        hydrated.current = false;
      });
  }, [status, view.state.instances.length]);

  const active = resolveActive(view);
  if (!view.authed || !active) {
    return (
      <>
        <AuthScreen />
        <ToastHost />
      </>
    );
  }

  return (
    <>
      <Layout route={route} navigate={navigate} title={meta.title} subtitle={meta.subtitle}>
        {route === "home" ? <HomePage navigate={navigate} /> : null}
        {route === "client" ? <ClientPage navigate={navigate} /> : null}
        {route === "versions" ? <JavaEditionPage navigate={navigate} /> : null}
        {route === "browse" ? <BrowsePage navigate={navigate} /> : null}
        {route === "wardrobe" ? <WardrobePage navigate={navigate} /> : null}
        {route === "accounts" ? <AccountsPage /> : null}
        {route === "settings" ? <SettingsPage /> : null}
      </Layout>
      <ClientMenu navigate={navigate} />
      <ToastHost />
    </>
  );
}
