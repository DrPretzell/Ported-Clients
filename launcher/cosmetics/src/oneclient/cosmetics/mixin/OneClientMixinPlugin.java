package oneclient.cosmetics.mixin;

import java.util.List;
import java.util.Set;
import org.objectweb.asm.tree.ClassNode;
import org.spongepowered.asm.mixin.extensibility.IMixinConfigPlugin;
import org.spongepowered.asm.mixin.extensibility.IMixinInfo;

/**
 * Picks the mixin set that matches how the running game names its classes.
 *
 * Older versions expose Fabric intermediary names to mods (AbstractClientPlayer
 * is class_742); 26.1 and later expose named classes. Applying a mixin whose
 * target is absent makes Mixin log an error, so the plugin keeps exactly one
 * player hook live instead of shipping a jar that only works on one lineup.
 */
public final class OneClientMixinPlugin implements IMixinConfigPlugin {
  private static Boolean named;

  @Override
  public void onLoad(String mixinPackage) {}

  @Override
  public String getRefMapperConfig() {
    return null;
  }

  @Override
  public boolean shouldApplyMixin(String targetClassName, String mixinClassName) {
    boolean modern = named();
    if (mixinClassName.endsWith(".NamedClientPlayerMixin")) return modern;
    if (mixinClassName.endsWith(".AbstractClientPlayerMixin") || mixinClassName.endsWith(".SkinManagerMixin")) {
      return !modern;
    }
    return true;
  }

  private static boolean named() {
    if (named == null) {
      // Looking a class up with Class.forName resolves its superclasses too,
      // which loads Entity before Mixin is ready and aborts the launch ("target
      // … was loaded too early"). A resource lookup answers the same question
      // without loading anything.
      ClassLoader loader = OneClientMixinPlugin.class.getClassLoader();
      boolean found = loader.getResource("net/minecraft/client/player/AbstractClientPlayer.class") != null;
      System.out.println("[OneClient] mixin targets: " + (found ? "named classes" : "intermediary names"));
      named = Boolean.valueOf(found);
    }
    return named.booleanValue();
  }

  @Override
  public void acceptTargets(Set<String> myTargets, Set<String> otherTargets) {}

  @Override
  public List<String> getMixins() {
    return null;
  }

  @Override
  public void preApply(String targetClassName, ClassNode targetClass, String mixinClassName, IMixinInfo mixinInfo) {}

  @Override
  public void postApply(String targetClassName, ClassNode targetClass, String mixinClassName, IMixinInfo mixinInfo) {}
}
