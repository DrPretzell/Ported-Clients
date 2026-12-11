package oneclient.cosmetics.mixin;

import oneclient.cosmetics.Cosmetics;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfoReturnable;

/**
 * The same player-skin hook as {@link AbstractClientPlayerMixin}, for the
 * Minecraft versions whose runtime uses named classes (26.1 and later) instead
 * of Fabric intermediary names. Everything is reached by reflection, so this
 * class compiles without a version's classes on the classpath; the mixin plugin
 * applies exactly one of the two, depending on which target exists at runtime.
 */
@Mixin(targets = "net.minecraft.client.player.AbstractClientPlayer")
public abstract class NamedClientPlayerMixin {
  @Inject(
      method = "getSkin()Lnet/minecraft/world/entity/player/PlayerSkin;",
      at = @At("RETURN"),
      cancellable = true,
      require = 0,
      expect = 0)
  private void oneclient$wardrobe(CallbackInfoReturnable<Object> info) {
    if (info.getReturnValue() == Cosmetics.cachedSkin()) return;
    Object profile = Cosmetics.profileOf(this);
    Object wardrobe = Cosmetics.override(info.getReturnValue(), profile);
    if (wardrobe != null) info.setReturnValue(wardrobe);
  }
}
