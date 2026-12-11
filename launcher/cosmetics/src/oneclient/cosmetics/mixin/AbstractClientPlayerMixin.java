package oneclient.cosmetics.mixin;

import oneclient.cosmetics.Cosmetics;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfoReturnable;

/**
 * The player entity's own skin accessor. This is what the renderer, the cape
 * layer and the tab list read every frame, and unlike SkinManager it is reached
 * for an offline profile too — the client resolves those through PlayerInfo and
 * a cached default skin, never through the session lookup.
 */
@Mixin(targets = "net.minecraft.class_742")
public abstract class AbstractClientPlayerMixin {
  @Inject(
      method = "method_52814()Lnet/minecraft/class_8685;",
      at = @At("RETURN"),
      cancellable = true,
      require = 0,
      expect = 0)
  private void oneclient$wardrobe(CallbackInfoReturnable<Object> info) {
    // Called every frame for every player: return before touching reflection
    // once the skin in place is already ours.
    if (info.getReturnValue() == Cosmetics.cachedSkin()) return;
    // The entity's profile lives on its PlayerInfo; read it without naming the
    // class so this mixin keeps compiling against one version's names only.
    Object profile = Cosmetics.profileOf(this);
    Object wardrobe = Cosmetics.override(info.getReturnValue(), profile);
    if (wardrobe != null) info.setReturnValue(wardrobe);
  }
}
