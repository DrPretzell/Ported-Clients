import { useCallback, useEffect, useState } from "react";

export type Route = "home" | "client" | "versions" | "browse" | "wardrobe" | "accounts" | "settings";

const ROUTES: Route[] = ["home", "client", "versions", "browse", "wardrobe", "accounts", "settings"];

function readRoute(): Route {
  const raw = window.location.hash.replace(/^#\/?/, "").split("?")[0];
  if (raw === "java") return "versions";
  if (raw === "web") return "client";
  if (raw === "servers") return "home";
  return (ROUTES.find((route) => route === raw) ?? "home") as Route;
}

export function useHashRoute(): [Route, (route: Route) => void] {
  const [route, setRoute] = useState<Route>(readRoute);

  useEffect(() => {
    const onChange = () => setRoute(readRoute());
    window.addEventListener("hashchange", onChange);
    if (!window.location.hash) window.history.replaceState(null, "", "#/home");
    return () => window.removeEventListener("hashchange", onChange);
  }, []);

  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, [route]);

  const navigate = useCallback((next: Route) => {
    window.location.hash = `#/${next}`;
  }, []);

  return [route, navigate];
}

export function requestNewInstance(): void {
  sessionStorage.setItem("oneclient.newInstance", "1");
}

export function takeNewInstanceRequest(): boolean {
  const value = sessionStorage.getItem("oneclient.newInstance") === "1";
  if (value) sessionStorage.removeItem("oneclient.newInstance");
  return value;
}

export function focusInstance(id: string): void {
  sessionStorage.setItem("oneclient.focusInstance", id);
}

export function takeFocusedInstance(): string | null {
  const value = sessionStorage.getItem("oneclient.focusInstance");
  if (value) sessionStorage.removeItem("oneclient.focusInstance");
  return value;
}

/** Home's Play button hands the chosen version to the Versions page and launches it. */
export function requestLaunch(id: string): void {
  focusInstance(id);
  sessionStorage.setItem("oneclient.launchInstance", id);
}

export function takeLaunchRequest(): string | null {
  const value = sessionStorage.getItem("oneclient.launchInstance");
  if (value) sessionStorage.removeItem("oneclient.launchInstance");
  return value;
}

export function useOnline(): boolean {
  const [online, setOnline] = useState(() => navigator.onLine);
  useEffect(() => {
    const up = () => setOnline(true);
    const down = () => setOnline(false);
    window.addEventListener("online", up);
    window.addEventListener("offline", down);
    return () => {
      window.removeEventListener("online", up);
      window.removeEventListener("offline", down);
    };
  }, []);
  return online;
}
