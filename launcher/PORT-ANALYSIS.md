# What this is, and how far it ports to a browser

An analysis of `OneLauncher-main (1)/` — Polyfrost's **OneLauncher / OneClient** — followed by the browser port in
this repository: what runs in a tab, what physically cannot, and the measured evidence for each verdict.

---

## 1. What the repository is

A single Rust workspace (GPL-3.0-only, version 2.14.1) that builds a desktop Minecraft launcher and a
pre-modded client distribution.

| Fact | Value |
| --- | --- |
| Language / toolchain | Rust 1.97, edition 2024 |
| Workspace crates | 15 under `packages/` |
| Rust source | 602 files, ~228,000 lines |
| Locked dependencies | 836 crates |
| GUI | Freya 0.5.4 (Skia rendering, `winit`), `plusrenderer` for the 3-D player preview |
| Persistence | SQLite through `sqlx` (`oneclient_db`, 10+ migrations) |
| Network | `reqwest` + `tokio`, `rustls` |
| Packaging | `cargo-packager` → NSIS, DMG, AppImage, DEB, RPM, Flatpak, AUR, COPR |
| Extras | Sentry, self-updater, Discord rich presence, Nix flake, SignPath code signing |

The crates split cleanly into a launcher core and the app shell:

- `oneclient_mc` — Mojang manifests, rules, arguments, install planning.
- `oneclient_core` — clusters (instances), game launch, crash diagnosis, screenshots, migration from other launchers.
- `oneclient_auth` — Microsoft device-code login, Xbox Live, Minecraft Services, offline accounts.
- `oneclient_java` — Java runtime discovery, checking and installation from seven vendors.
- `oneclient_net`, `polyio` — download/cache layer and file I/O.
- `oneclient_content`, `oneclient_cluster`, `oneclient_db` — mods, modpacks, bundles, SQLite.
- `oneclient_app` — the Freya UI (~117k lines), i18n, chat, notifications, routes.

### What the "launch" actually is

1. **Metadata** (`manifest.rs`): fetch Mojang's version manifest plus Polyfrost's mirror of Forge/NeoForge/Fabric/
   Quilt/Ornithe loader manifests, cached to `~/.cache/.../metadata.json` and refreshed in the background.
2. **Instance** (`core/clusters`): a cluster row in SQLite points at a game directory, a loader, Java policy, mods.
3. **Plan** (`install.rs::plan_downloads`): expand the version JSON into a list of files — client jar, rule-filtered
   libraries, native classifier jars, log config, every asset object — with sizes so progress bars have denominators.
4. **Download**: 32-way assets, 16-way libraries, SHA-1 verified, natives unpacked to a receipt-marked directory.
5. **Java** (`oneclient_java`): find or install a runtime (Adoptium, Corretto, GraalVM, Liberica, Microsoft, Mojang, Zulu).
6. **Assemble** (`arguments.rs`): substitute `${auth_player_name}`-style placeholders, apply OS/feature rules, choose
   G1/ZGC, add heap and user flags, build the classpath (with the legacy `asm-all` dedupe).
7. **Spawn** (`game/launch.rs`): `java [jvm args] mainClass [game args]`, detached, stdout/stderr piped into the UI's log view.
8. **Supervise**: parse exits and crashes, replay logs, diagnose mod problems, optionally bisect mods.
9. **Authenticate** (`msa.rs`): device code → Microsoft token → Xbox Live → XSTS → Minecraft Services → profile.

Steps 1, 3, 6 are pure data transformation. Steps 4, 5, 7, 8 and 9 need an operating system.

---

## 2. Browser feasibility, subsystem by subsystem

| Subsystem | In a tab? | Why |
| --- | --- | --- |
| Freya/Skia desktop UI | **No** | Native window + Skia surface. The port rewrites the UI in HTML/CSS/JS. |
| Mojang metadata, version inheritance | **Yes** | Measured `Access-Control-Allow-Origin: *`, see §3. |
| Rule evaluation, argument templates | **Yes** | Pure functions; ported and tested. |
| Download planning (sizes, file list) | **Yes** | Needs the asset index, which is CORS-open. |
| Reading library/asset **bytes** | **No** | `libraries.minecraft.net` and `resources.download.minecraft.net` send no ACAO. |
| Writing the game directory | **No** (practically) | File System Access API exists, but it cannot read the CDN bytes above, so a pure-web installer cannot fetch what it would write. No path guarantees either. |
| Microsoft token exchange | **No** | The device-code POST response carries no ACAO; the browser would send it and then be unable to read the reply (§3). |
| Starting `java` | **No, by design** | No process API, no argv, no working directory. |
| Java runtime discovery | **No** | Needs the filesystem and `java -version`. |
| SQLite instance store | **No** (native) | Replaced by `localStorage` for instance settings; game data stays on disk via the bridge. |
| Modrinth/CurseForge browsing | **Yes** (`api.modrinth.com` is CORS-open) | Not ported — this build focuses on the launch path. |
| Crash diagnosis / log replay / bisect | **No** | Needs the process, the log files and the game directory. |
| Self-update | **No** | Web pages cannot replace themselves. |

**Verdict:** the launcher's *brain* ports; its *hands* do not. So the port splits:

```
┌──────────────────────────── browser tab ────────────────────────────┐
│  UI (HTML/CSS)                                                      │
│  src/rules.js  src/args.js  src/plan.js  src/version.js  src/launch.js │
│      ↳ resolve any version, evaluate rules, plan the download,      │
│        build the exact argv — all on live Mojang data               │
└───────────────────────────────┬─────────────────────────────────────┘
                                │ same-origin HTTP + SSE
┌───────────────────────────────┴─────────────────────────────────────┐
│  bridge (Bun, 127.0.0.1)                                            │
│      ↳ writes files, exchanges Microsoft tokens, spawns Java,       │
│        streams the game's stdout/stderr back                        │
└─────────────────────────────────────────────────────────────────────┘
```

The bridge is deliberately small: it owns three capabilities and delegates every decision to `src/`.

---

## 3. Measured CORS behaviour (December 2026)

Requests sent with `Origin: http://127.0.0.1:5177`:

| URL | Status | `Access-Control-Allow-Origin` |
| --- | --- | --- |
| `launchermeta.mojang.com/mc/game/version_manifest_v2.json` | 200 | `*` |
| `piston-meta.mojang.com/.../1.20.1.json` | 200 | `*` |
| `piston-data.mojang.com/.../client.jar` | 200 | `*` |
| `piston-meta.mojang.com/.../5.json` (asset index) | 200 | `*` |
| `launchermeta.mojang.com/v1/products/java-runtime/.../all.json` | 200 | `*` |
| `libraries.minecraft.net/.../java-objc-bridge-1.1.jar` | 200 | **none** |
| `resources.download.minecraft.net/b6/b62c...` (asset object) | 200 | **none** |
| `repo1.maven.org/.../asm-9.7.jar` | 200 | **none** |
| `meta.fabricmc.net/v2/versions/loader` | 200 | `*` |
| `api.modrinth.com/v2/project/sodium` | 200 | `*` |
| `login.microsoftonline.com/.../devicecode` (POST) | 400 | **none** |
| `login.microsoftonline.com/.../token` (OPTIONS preflight) | 200 | `*` |
| `api.minecraftservices.com/minecraft/profile` | 401 | **none** |
| `user.auth.xboxlive.com/user/authenticate` (OPTIONS) | 200 | `*` |

Two conclusions drive the architecture:

1. **Metadata is free, bytes are not.** A page can learn everything about a version but cannot read a single
   library or asset object. Preflighted JSON POSTs to Microsoft are answered, but the actual token response has no
   ACAO, so the browser drops it.
2. **The bridge is not a convenience** — it is the only way to get from a plan to a running game.

---

## 4. What this port implements

~5,300 lines of JavaScript, no runtime dependencies.

| Original (Rust) | Port (JS) | Behaviour carried over |
| --- | --- | --- |
| `oneclient_mc/src/rules.rs` | `src/rules.js` | OS/arch/feature rules, composite OS names, last-match-wins, the all-disallow special case |
| `oneclient_mc/src/arguments.rs` | `src/args.js` | placeholders, space-splitting quirk, `-cp`/natives fallbacks, G1/ZGC thresholds, compact headers, flag gating, argument dedupe, ASM classpath rule |
| `oneclient_mc/src/install.rs` | `src/plan.js` | asset/library/native/log-config plan, legacy-asset warning, Maven-base loader libraries |
| `oneclient_mc/src/manifest.rs` | `src/version.js`, `src/merge.js` | manifest fetch, `inheritedFrom` merge, Fabric profile merge |
| `oneclient_core/src/game/launch.rs` (assembly) | `src/launch.js` | full argv, classpath, logging argument |
| `oneclient_auth/src/msa.rs` | `server/auth.js` | device code → XBL → XSTS → Minecraft Services → profile + entitlement check |
| `oneclient_net` download loop | `server/installer.js` | SHA-1 verified, atomic `.part` → rename, native unpacking |
| `oneclient_java` (discovery) | `server/java.js` | PATH/`JAVA_HOME`/vendor-dir probing, major + bitness parsing |
| `game/process.rs` (spawn + pipe) | `server/launcher.js` | `javaw` preference on Windows, line-buffered stdout/stderr |

### Deliberate divergences

- **Rule features** are evaluated with standard semantics (`is_demo_user` etc. must equal the requested value); the
  Rust implementation's negative-logic expression is effectively "any feature not at its default", which would
  enable demo/quick-play arguments in odd combinations. Vanilla manifests are unaffected.
- **Rust keeps the "all rules disallow → allow" special case**, and so does this port, because no vanilla manifest
  contains such a list and matching the source is more useful than matching the reference launcher.
- **Classpath order is deterministic** (first-seen order, client jar last). The Rust code collects into a `HashSet`,
  so its order is arbitrary; Java tolerates both, but reproducible commands are easier to diff.
- **Asset totals** are summed from `objects[].size` when an index has no `totalSize` (1.8.9 and 1.12.2 indexes
  omit it; 1.20.1 includes it).
- **Loader libraries**: Fabric's profile declares `{name, url: "https://maven.fabricmc.net/", sha1, size}` with no
  resolved download. The Rust side consumes `interfrost`'s pre-resolved manifest; this port synthesizes the Maven
  path from the coordinate.
- **Natives extraction** shells out to the platform `tar` (bsdtar on Windows 10+) instead of linking a zip crate.
  Only pre-1.13 LWJGL 2 manifests need it; modern versions put native jars on the classpath.
- **Not ported at all**: Forge/NeoForge/Quilt/Ornithe installers, modpack import, mod browsing/updating, bundles,
  Discord presence, cosmetics, crash diagnosis, log replay, mod bisect, Java auto-download, OneDrive guards,
  self-update, i18n (English only). These are large subsystems, not launch-path requirements.

---

## 5. Running it

```sh
bun run dev              # bridge + client → http://127.0.0.1:5177
bun run server/static.js # browser-only mode → http://127.0.0.1:5178
bun test                 # 53 offline tests
bun run test:live        # 2 tests against real Mojang metadata
```

Game files land in `~/.oneclient-web` (`ONECLIENT_WEB_HOME` overrides):

```
libraries/  assets/{objects,indexes,log_configs}/  versions/<id>/<id>.jar
natives/<id>/  instances/<instance-id>/
```

Sign-in is the real device-code flow with the client id from `oneclient_common/src/constants.rs`; the resulting
Minecraft access token stays in the bridge process, is redacted from logs, and is injected only into the argv.

## 6. Security notes

- The bridge binds `127.0.0.1` only and refuses API requests whose `Origin` is not its own host, so a hostile page
  cannot drive it (localhost CSRF).
- Session tokens are in-memory in the bridge, never in `localStorage`, never in the page.
- Downloads are SHA-1 verified before the `.part` file is renamed into place.
- The original is GPL-3.0-only; this port is a derivative and stays under that licence. The Microsoft client id
  and Polyfrost metadata endpoints are used read-only, exactly as the desktop app uses them.

## 7. Verification performed

- 53 unit tests over rules, argument templates, JVM tuning, classpath dedupe, planning and merging.
- 3 live tests: resolve 1.20.1 from Mojang's real manifest (3,600 assets, 64 libraries), build the command and
  check every placeholder is filled; merge Fabric 0.16.10 and confirm the loader libraries reach the plan; then run
  the real installer against one live asset object and verify the written file's SHA-1.
- Bridge checked over HTTP: health with Java discovery, vanilla plan (738 MB for 1.20.1, 1.20.1-appropriate ±),
  Fabric plan, install job + SSE stream + cancellation, launch refusal when files are missing, and the
  cross-origin guard (403). Page, modules and styles served; the UI was loaded in a browser and its Overview,
  Launch and version-picker views were exercised against live metadata with a clean console.

**Not performed:** a full install (~740 MB for 1.20.1) and an actual game launch, because that writes a gigabyte to
 the user's disk and opens a game window on their desktop without being asked. The install and spawn paths are the
 same functions the tests exercise for planning, hashing and argument assembly, but no end-to-end launch was observed.

One environment note: the newest release in Mojang's manifest at the time of writing (26.3) requires Java 25, and
this machine has Java 21. The port detects that, refuses to spawn a doomed JVM and points at Adoptium; versions that
run on Java 21 (1.21.8 and older) are fully launchable here.
