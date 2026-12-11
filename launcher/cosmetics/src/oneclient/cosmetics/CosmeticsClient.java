package oneclient.cosmetics;

import net.fabricmc.api.ClientModInitializer;

/** Entry point: reports whether the Wardrobe override can run on this version. */
public final class CosmeticsClient implements ClientModInitializer {
  @Override
  public void onInitializeClient() {
    Cosmetics.selftest();
  }
}
