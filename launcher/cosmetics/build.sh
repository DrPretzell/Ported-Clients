#!/usr/bin/env bash
# Builds cosmetics/dist/oneclient-cosmetics-<version>.jar.
#
# Needs a JDK 17+ and the two libraries Fabric already downloaded for a launch:
#   MIXIN_JAR    sponge-mixin (org.spongepowered.asm.mixin.*)
#   AUTHLIB_JAR  com.mojang:authlib (GameProfile)
# The jar is committed to dist/ so a checkout needs no JDK; rebuild it after
# changing the sources or the textures.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
cd "$here"
version="1.0.0"
out="$here/dist"
classes="$out/classes"

: "${MIXIN_JAR:?set MIXIN_JAR to sponge-mixin.jar}"
: "${AUTHLIB_JAR:?set AUTHLIB_JAR to authlib.jar}"
: "${FABRIC_JAR:?set FABRIC_JAR to fabric-loader.jar}"
: "${ASM_JAR:?set ASM_JAR to the asm-tree jar used by the mixin plugin}"
javac="${JAVAC:-javac}"
jar="${JAR:-jar}"

rm -rf "$classes"
mkdir -p "$classes" "$out"

sources=()
while IFS= read -r file; do sources+=("$file"); done < <(find src -name '*.java')

# No refmap: the mixin names are intermediary, the namespace the game runs
# in, so the annotation processor is not needed (and it wants ASM jars).
"$javac" -proc:none --release 17 -d "$classes" -cp "$MIXIN_JAR;$AUTHLIB_JAR;$FABRIC_JAR;$ASM_JAR" "${sources[@]}"

cp fabric.mod.json oneclient-cosmetics.mixins.json "$classes/"
mkdir -p "$classes/assets/oneclient/textures/skins"
# The mod names capes cape_<id>.png so a cape id can never collide with a skin.
cp assets/skins/*.png "$classes/assets/oneclient/textures/skins/"
for cape in assets/capes/*.png; do
  cp "$cape" "$classes/assets/oneclient/textures/skins/cape_$(basename "$cape")"
done

(cd "$classes" && "$jar" cf "../oneclient-cosmetics-$version.jar" .)
echo "built $out/oneclient-cosmetics-$version.jar"
