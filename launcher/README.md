# OneClient Web

A browser port of [Polyfrost OneLauncher / OneClient](https://github.com/Polyfrost/OneLauncher). The launcher's
own launch-planning engine runs in the tab, and a small local bridge supplies the things a browser cannot do:
write game files, exchange a Microsoft token, download the right Java runtime and spawn Java.

The shell is kept one-to-one with OneClient's main menu: the original star mark and `logo.svg` wordmark from
`packages/oneclient_app/assets`, Poppins and JetBrains Mono, the PolyGlass Dark palette
(`#11171C` / `#D5DBFF` / `#2B4BFF`), the 80 px top navbar, and the Caves & Cliffs art as the offline fallback.
Home is the art-backed active-version panel with **Play in browser** and recent versions below it; the navbar is Home, Client,
Versions, Browse and Wardrobe, with the account name, Offline/Microsoft tag and control centre at the right. Instance banners come from OneClient's version-art manifest,
and the boot screen uses the same art, mark and wordmark instead of a generic spinner.

## Run it

Requires **Bun 1.1+** (the repo ships one). You do not need a global JDK: OneClient downloads the Java runtime each
Minecraft version declares (Java 21 for 1.20.5, Java 25 for 26.x) into its own `java/` folder on first launch.

```sh
bun install
bun run open         # build, start the bridge, open the client in your browser
bun run dev          # same browser-first start, for development
```

Both start the bridge and point the default browser at <http://127.0.0.1:5177/#/home>;
`bun server/bridge.js --open` does the same for an already built checkout. Either way the client is
also reachable at <http://127.0.0.1:5177>. There is no desktop shell: the client is the tab. Only
the Java Edition game itself opens in its own window, because a JVM cannot render in a page. The
bridge detects Java, caches Mojang/Fabric metadata on disk and hosts the client. Versions already
installed on this computer carry a small `oneclient-instance.json` and are discovered from
disk, so opening the client in another browser profile shows the same versions instead of an
empty Home. The last offline look is still recorded in `client-profile.json`, but accounts are never
created automatically: you register an offline client or sign in with Microsoft before the launcher opens.

Static mode (no bridge, accounts and planning only):

```sh
bun run serve:static # http://127.0.0.1:5178
```

## Accounts

- **Offline client accounts** are created on the login screen. Choose **Offline client**, then register with a
  username, a Gmail address, a password and the same password again. The password is salted with PBKDF2-SHA256
  (120,000 rounds) and only the hash is stored in this browser; login needs the username and password. A new account
  gets Minecraft's real offline UUID, `MD5("OfflinePlayer:" + name)` with UUID v3 bits, so offline servers see the
  same player. Instances whose id still carries the Fabric build (for example `1.21.6-fabric0.20.1`) are planned and
  launched against the base `1.21.6`.
- **Microsoft accounts** use the same device-code flow as `oneclient_auth`: Microsoft → Xbox Live → XSTS →
  Minecraft Services, opened with the Microsoft logo on the login screen. The exchange happens in the bridge, never
  in page JavaScript; the session is saved in `accounts.json` with owner-only permissions and re-listed after a
  restart. Multiple accounts can be saved; sign out to switch.

The launcher is login-gated: a registered offline login or a Microsoft sign-in comes first, then Home and the
installed versions appear. A version-1 account had no password, so an upgrade removes it once and asks you to
register or sign in. Offline registration needs no Microsoft account and no bridge.

## Sections

| Section | What it does |
| --- | --- |
| **Home** | OneClient's art-backed active version, per-version recent banners and the other-versions tile, with the active account name and Offline/Microsoft tag in the navbar. Its **Play in browser** button opens the browser client in a new tab, not a desktop Java window. |
| **Client** | The client-open section: opens the Pretzel browser build (Minecraft in a tab), with an editable client address for a local or self-hosted build. |
| **Versions** | Instances, Mojang version picker, Fabric, per-version Java, install status/files/console/mods, command preview, launch. The instance header shows **Browser**; the host platform for libraries is chosen automatically. |
| **Browse** | Live Modrinth search with one-click **Install** into a chosen instance; enables Fabric, downloads the instance's files when they are missing, then installs the mod and its dependencies. |
| **Wardrobe** | Draggable third-person 3D model built from the real skin sheet, Steve/Alex/custom bodies, a Minecraft username search and PNG upload, the cosmetic store bundles, and the full 26-cape catalogue, free and offline. Applied in game when you launch. |
| **Accounts** | Signed-in account details, Gmail and player UUID for offline clients, saved accounts, sign-out and removal. |
| **Friends / Notifications** | A local friend list for offline clients, or the OneClient Plus roster, incoming and sent requests and add-by-name for Microsoft accounts; the bell keeps launcher events and friend requests. |
| **Settings** | Offline mode, memory, Java runtime, storage and client reset. |

## Client menu

<kbd>Right Shift</kbd> opens the launcher-side client menu anywhere in the tab. It can also be opened from the
control centre behind the avatar. The menu is launcher settings only: Profiles, Keybinds, Screenshots, Cosmetics,
General and in-game placeholders. The floating corner button and the menu's duplicate Mods screen are not used;
Friends and Notifications live in the top bar. <kbd>Esc</kbd> closes it, Tab stays inside it, and the control centre
has a **Client menu** row for a mouse or a keyboard without a Right Shift key.

Mods are managed in **Versions → Mods** (the instance's own `mods/` folder: add, remove, enable/disable, or install
the built-in OneClient pack) and installed from **Browse**. The
in-game **Mods** screen in Minecraft is the external OneConfig/Mod Menu mod, not this launcher menu; a browser tab
cannot draw over the game window.

## Java and mods

- A version's `javaVersion.majorVersion` decides its runtime, with a version-id fallback for older JSON that does not
  declare one (Java 8 through 1.16.5, 17 for 1.17–1.20.4; the Java 16 declaration on 1.17 is mapped to 17, 21 for
  1.20.5+, 25 for 26.x). OneClient looks for a matching
  installed runtime first, then downloads Eclipse Temurin from Adoptium into `~/.pretzel-client/java/temurin-<major>`
  and uses it only for that version. 1.20.5 therefore keeps Java 21 while 26.1.2 uses Java 25.
- The install plan includes the platform classifier jars for modern LWJGL 3. They stay on the classpath, so the game
  can load `lwjgl.dll` instead of failing in `RenderSystem`.
- Browse installs a mod's latest file built for the instance's Minecraft version and Fabric loader, verifies its
  SHA-1, writes it to the instance `mods/` folder and resolves required Modrinth dependencies. A Vanilla instance is
  offered **Enable Fabric & install**: that enables Fabric, downloads the instance's missing files (waiting for the
  install job before touching `mods/`), then installs the mod, so one click leaves a launchable instance.
- Mods are loaded by Fabric at game launch; the 1.20.5 Fabric check loaded Fabric API as one mod.

## Wardrobe in game

Picking a body or cape writes two local things into the instance before launch, so it works with no account and no
network:

- **Every instance:** a resource pack (`OneClientWardrobe`) that replaces all 18 default player skins, both models of
  all nine vanilla characters, with the chosen 64x64 sheet. Vanilla versions show it too.
- **Fabric instances:** the bundled `oneclient-cosmetics` mod. It mixins into `SkinManager` and
  `AbstractClientPlayer#getSkin`, resolves the same textures, can switch the wide/slim model, and adds the cape — a
  cape only exists in the profile Mojang sends, and an offline profile has none. Its assets hold all 26 capes as
  `cape_<id>.png`. A selected Minecraft name's sheet is downloaded by the bridge (or kept from the last download in
  `~/.pretzel-client/cache/skins`), so a launch with no network still wears it. The mod carries both naming schemes:
  Fabric intermediary (`class_742`) for 1.20.x–1.21.x and named classes (`AbstractClientPlayer#getSkin`) for 26.x;
  a mixin plugin enables only the hook whose target exists. On 26.1.2 it logs `Wardrobe ready for Passmoon` and
  `Wardrobe applied in game to Passmoon` with a custom body and cape, and the pack declares that client's own pack
  format (`min_format`/`max_format`, 84) so 26.1.2 stops rejecting it.

Both are staged by `prepareLaunch` from `request.cosmetics`; a launch without that field clears the pack and mod again
so a Microsoft account keeps its own skin. `cosmetics/tools/Img.java` regenerates the cape art into
`cosmetics/assets/capes` (for the mod) and `web/public/brand/capes` (for the thumbnails), and
`cosmetics/build.sh` builds the jar with a JDK plus the Fabric loader and Mixin jars a launch already downloaded.

## Banners

Instance banners come from OneClient's version-art manifest at
`https://data-v2.polyfrost.org/oneclient/versions/arts.json`, served by the bridge at `/api/version-arts`. The
resolution matches the Rust launcher: exact patch, the numeric patch for a pre-release, then the major.minor line,
then a bare major, then `default`. So `26.1.2` shows Tiny Takeover, `1.21.6` shows Chase the Skies, and an unknown
version gets the dirt background. The Home hero uses the active instance's real art, and every recent banner uses
its version's art. If the bridge is offline, the hero falls back to the original brand image and card banners
fall back to generated art so the layout still has artwork.

## What is real

- Version metadata, rule evaluation, download plans, Fabric profile merging and launch-command assembly are the
  Rust launcher's logic ported to `src/` and shared by the browser and the bridge.
- Version key art comes from the same Polyfrost-hosted manifest the Rust launcher uses, not from a generated
  placeholder.
- Install downloads from Mojang and Fabric with SHA-1 verification; launch starts the actual JVM.
- Java 25 was downloaded from Adoptium, verified and used to launch 26.1.2 on this machine.
- Microsoft sign-in is the real device-code flow; starting it returns a genuine Microsoft code
  (`https://www.microsoft.com/link`).
- Modrinth results, mod files and skins are live services, not placeholders.

## Layout

| Path | What it is |
| --- | --- |
| `src/` | Ported launcher engine (plain ES modules, no DOM/Node). |
| `server/bridge.js` | Local bridge: jobs/SSE, metadata cache, auth, install, launch, mod downloads. |
| `server/auth.js` | Microsoft device code → Xbox Live → XSTS → Minecraft Services. |
| `server/javaRuntime.js` | Per-version Eclipse Temurin download, SHA-256 check and extraction. |
| `server/installer.js` | SHA-1 verified downloads, atomic writes, native unpacking. |
| `server/launcher.js` | The only JVM spawn. |
| `server/static.js` | Static client with no bridge. |
| `web/src/` | React + TypeScript client, bundled by Bun into `web/dist`. |
| `web/src/lib/offline.ts` | Minecraft's name-derived offline UUID, checked against OneClient's own value. |
| `web/src/lib/passwords.ts` | PBKDF2-SHA256 hashing and the Easy/Middle/Hard password meter. |
| `web/src/lib/localFriends.ts` | The per-account friend list for offline clients. |
| `web/src/components/AuthScreen.tsx` | The login gate: Offline client, Microsoft account, Login and Register. |
| `web/public/brand/` | OneClient's mark, wordmark, Steve/Alex bodies and home art from the Rust source. |
| `web/public/fonts/` | Poppins and JetBrains Mono from the Rust source. |
| `test/unit/` | 152 offline tests for the ported engine, ZIP reader, shortcuts, instance discovery, the account migration and registration race, offline UUIDs, password hashing and strength, engine host, Java selection, Wardrobe staging, version art, the browser client address and mod-name guards. |

## Commands

```sh
bun run dev        # build + bridge at 127.0.0.1:5177 and open the browser
bun run build      # web/dist
bun run typecheck  # tsc --noEmit
bun test           # 152 offline tests
bun run test:live  # real Mojang/Fabric metadata (needs network)
```

## Limits

- **This repository opens the browser client, not the Rust desktop launcher.** `bun run open` points the default
  browser at `http://127.0.0.1:5177/#/home`, and Home's **Play in browser** opens the browser build
  (`https://drpretzell.github.io/Ported-Clients/client/client.html`) in a new tab. A native OneClient window is the
  separate Rust app, not this shell.
- **Friends have two modes.** An offline client gets a local friend list, one per registered account, which stays
  in this browser and has no live presence. A Microsoft account uses OneClient Plus over REST: open Friends, accept
  the terms and connect. The bridge joins the Minecraft session to `plus.polyfrost.org` and keeps the Plus token in memory. While
  the app is open, the browser polls the friend and request lists and puts incoming requests in the bell even when
  Friends is closed; a reload reconnects after the first consent, and Disconnect stops that. Notifications are local
  to this browser and also include launcher toasts. Chat, groups, live presence and party invites still need the
  native app's websocket.
- **Java Edition still runs outside the tab.** A JVM cannot render inside a browser page. Home and the Client page open the Pretzel browser build in a new tab; **Versions** keeps the Java Edition launcher, which starts the game in its own window when you choose it.
- **The Client menu listens in the tab, not the game window.** While Java Edition has focus, Right Shift goes to the
  game. Focus the tab (or use the control centre) to open the launcher menu; a page cannot see keys typed into
  another application.
- Vanilla and Fabric only. Forge, NeoForge, Quilt and Ornithe installers are not ported.
- Browse installs one mod project at a time plus its required dependencies; modpacks are not bundled.
- Offline capes are drawn by the client's own mod, so they are local like a client-side skin: other players see the
  vanilla default, not the cape. Capes need Fabric; a vanilla instance only gets the body through the resource pack.
- Pre-1.6 versions use a legacy asset layout that this port warns about instead of installing.
- The bridge binds to `127.0.0.1` only. Microsoft tokens stay in `accounts.json` (0600) and never enter
  `localStorage`; offline accounts and their password hashes never leave the browser. The local password is a
  convenience gate for this browser, not a server-side account.
- The default game directory is still `~/.pretzel-client` so an install made before the browser port was renamed
  OneClient is not orphaned. Set `ONECLIENT_WEB_HOME` to move it.

## Licence

The original is GPL-3.0-only; this port is derived from it and distributed under the same licence. See
`OneLauncher-main (1)/OneLauncher-main/LICENSE`.
