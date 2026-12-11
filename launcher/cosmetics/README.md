# OneClient Cosmetics (paused, not wired in)

Prototype for showing the Wardrobe skin and cape inside Java Edition:

- `assets/skins/*.png`, `assets/capes/*.png` — the 64×64 body sheets and 64×32 capes.
- `src/oneclient/cosmetics/**` — a small Fabric client mod. It resolves the chosen
  textures through reflection and swaps the skin the game returns for a profile,
  which is the only way to give an offline account a cape.
- `build.sh` — builds `dist/oneclient-cosmetics-1.0.0.jar` (needs `MIXIN_JAR`,
  `AUTHLIB_JAR`, and a JDK 17+).
- `wardrobe.js` — bridge-side helpers: writes a resource pack that replaces the
  default player skins and enables it in `options.txt`.
- `tools/Img.java` — regenerates the cape textures.

**Nothing imports this and no jar is built.** `server/bridge.js` does not reference
it, and the Wardrobe page still says its capes are a local preview. The work was
paused before it was connected to the launch path, so it has no effect on the
client that ships today.
