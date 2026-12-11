package oneclient.cosmetics.mixin;

import com.mojang.authlib.GameProfile;
import java.util.function.Supplier;
import oneclient.cosmetics.Cosmetics;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfoReturnable;

/**
 * Replaces the skin the game resolved for a profile with the one picked in
 * OneClient's Wardrobe, and gives an offline profile the cape it cannot have.
 *
 * The target is {@code SkinManager#getSkin(GameProfile)}, which returns a
 * {@code Supplier<PlayerSkin>}: that is what the local player renderer, the tab
 * list and the skin preview read. {@code getInsecureSkin} is kept as a second,
 * cheaper hook because some call sites use it directly.
 *
 * Names are Fabric intermediary, the namespace the game runs in.
 * {@code require = 0} keeps a mismatch on another Minecraft version harmless:
 * the injection is skipped and the game uses the vanilla skin.
 */
@Mixin(targets = "net.minecraft.class_1071")
public abstract class SkinManagerMixin {
  @Inject(method = "<init>", at = @At("RETURN"), require = 0, expect = 0)
  private void oneclient$installed(CallbackInfo info) {
    System.out.println("[OneClient] Wardrobe override installed");
  }

  @Inject(
      method = "method_52858(Lcom/mojang/authlib/GameProfile;)Ljava/util/function/Supplier;",
      at = @At("RETURN"),
      cancellable = true,
      require = 0,
      expect = 0)
  private void oneclient$applyToSupplier(
      GameProfile profile, CallbackInfoReturnable<Supplier<Object>> info) {
    final Supplier<Object> original = info.getReturnValue();
    if (original == null) return;
    // An anonymous class, not a lambda: Mixin cannot always rewrite the
    // invokedynamic a lambda compiles to inside an injection handler.
    info.setReturnValue(
        new Supplier<Object>() {
          @Override
          public Object get() {
            Object vanilla = original.get();
            Object wardrobe = Cosmetics.override(vanilla, profile);
            return wardrobe != null ? wardrobe : vanilla;
          }
        });
  }

  @Inject(
      method = "method_52862(Lcom/mojang/authlib/GameProfile;)Lnet/minecraft/class_8685;",
      at = @At("RETURN"),
      cancellable = true,
      require = 0,
      expect = 0)
  private void oneclient$applyDirect(
      GameProfile profile, CallbackInfoReturnable<Object> info) {
    Object wardrobe = Cosmetics.override(info.getReturnValue(), profile);
    if (wardrobe != null) info.setReturnValue(wardrobe);
  }
}
