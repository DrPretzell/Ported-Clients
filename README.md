# Ported Clients

The OneClient browser launcher and the browser Minecraft client.

## Play the client

Open <https://drpretzell.github.io/Ported-Clients/client/client.html>. The client
loads its game files in the tab and does not start a desktop Java window.

## Run the launcher

The launcher is in `launcher/`. It needs Bun 1.1 or newer.

```sh
cd launcher
bun install
bun run open
```

`bun run open` builds the tab client, starts the local bridge at
`http://127.0.0.1:5177` and opens it in the default browser. The launcher's
**Client** page opens the browser client in a new tab.

## Layout

| Path | What it is |
| --- | --- |
| `client/` | The browser Minecraft client build and its assets. |
| `launcher/` | The OneClient browser launcher source (React + TypeScript + Bun bridge). |

The upstream Rust OneLauncher tree is not vendored here. The launcher keeps its
brand assets and licence notes in `launcher/README.md`.
