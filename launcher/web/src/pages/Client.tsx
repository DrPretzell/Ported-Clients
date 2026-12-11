import { useState } from "react";
import { Icon } from "../components/Icons";
import { Button, Card, Chip, Field, toast } from "../components/ui";
import { useOnline, type Route } from "../lib/hooks";
import {
  DEFAULT_CLIENT_URL,
  normalizeClientUrl,
  openWebClient,
  readClientUrl,
  resetClientUrl,
  saveClientUrl,
} from "../lib/webClient";

/**
 * The client-open section. The game itself is the browser build, so Play opens
 * a tab; the desktop JVM is not started from here.
 */
export function ClientPage({ navigate }: { navigate: (route: Route) => void }) {
  const online = useOnline();
  const [url, setUrl] = useState(readClientUrl);
  const [draft, setDraft] = useState(url);
  const [error, setError] = useState("");

  const open = () => {
    const target = normalizeClientUrl(url);
    if (!openWebClient(target)) {
      toast("The browser blocked the new tab. Allow pop-ups for this page, then try again.", "error");
      return;
    }
    toast("Browser client opened in a new tab", "success");
  };

  const save = () => {
    const text = draft.trim();
    if (!text) {
      setError("Enter the address of a browser client.");
      return;
    }
    try {
      const parsed = new URL(text);
      if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
        setError("The address must start with http:// or https://.");
        return;
      }
    } catch {
      setError("Enter a full address, for example https://example.com/client.html.");
      return;
    }
    const next = saveClientUrl(text);
    setUrl(next);
    setDraft(next);
    setError("");
    toast("Client address saved", "success");
  };

  const reset = () => {
    const next = resetClientUrl();
    setUrl(next);
    setDraft(next);
    setError("");
    toast("Client address reset", "info");
  };

  return (
    <div className="stack">
      <Card
        title="Play in your browser"
        subtitle="The Minecraft client opens in a browser tab. No desktop game window starts from this launcher."
        action={
          <Button variant="primary" icon={<Icon name="play" size={16} />} onClick={open}>
            Open client
          </Button>
        }
      >
        <div className="chip-row">
          <Chip tone="muted" icon="cube">
            Browser client
          </Chip>
          <Chip tone="blue" icon="globe">
            Browser
          </Chip>
          <Chip tone={online ? "green" : "red"} icon={online ? "globe" : "wifioff"}>
            {online ? "Online" : "Offline"}
          </Chip>
        </div>
        <p className="muted">
          The client is the browser build. It loads in a new tab and plays Minecraft without Java. The launcher
          tab stays open for versions, mods and accounts.
        </p>
        <p className="fineprint">Client address: {url}</p>
      </Card>

      <Card title="Client address" subtitle="Use a local or self-hosted browser build when you do not want the default page.">
        <Field
          label="Client URL"
          hint="The page that starts the game. It must use http:// or https://."
          error={error}
        >
          <input
            className="input"
            value={draft}
            placeholder={DEFAULT_CLIENT_URL}
            spellCheck={false}
            onChange={(event) => {
              setDraft(event.target.value);
              setError("");
            }}
          />
        </Field>
        <div className="chip-row">
          <Button variant="primary" onClick={save}>
            Save address
          </Button>
          <Button variant="secondary" onClick={reset}>
            Use default
          </Button>
          <Button variant="outline" onClick={() => setDraft(url)}>
            Undo
          </Button>
        </div>
        <p className="fineprint">
          If a new tab is blocked, <a href={url} target="_blank" rel="noreferrer">open this address directly</a>.
        </p>
      </Card>

      <Card title="Java Edition" subtitle="Java versions still run in their own window.">
        <p className="muted">
          The Versions page keeps the Java Edition launcher. Install, mod and launch a version there when you want the
          desktop game.
        </p>
        <Button variant="secondary" icon={<Icon name="cube" size={15} />} onClick={() => navigate("versions")}>
          Open Versions
        </Button>
      </Card>
    </div>
  );
}
