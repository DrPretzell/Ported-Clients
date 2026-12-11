package oneclient.cosmetics;

import com.mojang.authlib.GameProfile;
import java.lang.reflect.Constructor;
import java.lang.reflect.Field;
import java.lang.reflect.Modifier;
import java.util.Locale;

/**
 * Shows the skin and cape selected in OneClient's Wardrobe on the local player,
 * offline accounts included: the game only knows the player name and UUID we
 * pass at launch, so nothing but a client-side override can give an offline
 * profile a cape.
 *
 * Everything here goes through reflection on purpose. The mod is compiled
 * against one Minecraft version's Fabric intermediary names; naming the game
 * classes directly would tie the jar to a single remapping, and a missing class
 * would take the whole launch down with it. If any lookup fails,
 * {@link #override} returns {@code null} and vanilla behaviour stands.
 */
public final class Cosmetics {
  private static final String PLAYER = System.getProperty("oneclient.cosmetics.player", "");
  private static final String SKIN = System.getProperty("oneclient.cosmetics.skin", "steve");
  private static final String CAPE = System.getProperty("oneclient.cosmetics.cape", "none");
  private static final String TEXTURE_ROOT = "textures/skins/";
  /** 1.20.2–1.21 call the wide body "default"; later versions call it "wide". */
  private static final String[] WIDE_NAMES = {"default", "wide", "normal", "classic"};

  private static boolean broken;
  private static boolean applied;
  private static Object cached;
  /** Names the game asked about, so a missed hook is visible in the log. */
  private static final java.util.Set<String> seen = java.util.concurrent.ConcurrentHashMap.newKeySet();
  private static final java.util.Map<Class<?>, java.lang.reflect.Field[]> FIELDS =
      new java.util.concurrent.ConcurrentHashMap<>();
  /** Entity to GameProfile; the renderer asks for a skin every frame. */
  private static final java.util.Map<Object, Object> PROFILES =
      java.util.Collections.synchronizedMap(new java.util.WeakHashMap<>());

  private Cosmetics() {}

  /**
   * Runs at client start. Building the skin now proves the reflection path and
   * the texture names work on this exact version, instead of waiting for a
   * world to load and failing silently there.
   */
  public static void selftest() {
    if (PLAYER.isEmpty()) {
      System.out.println("[OneClient] Wardrobe is off: this launch carried no selection.");
      return;
    }
    Object skin = build(null);
    System.out.println(
        skin != null
            ? "[OneClient] Wardrobe ready for " + PLAYER + " (" + SKIN + ", cape " + CAPE + ")"
            : "[OneClient] Wardrobe will retry once a player is rendered.");
  }

  /**
   * @param vanilla the skin the game would have used
   * @param profile the profile being rendered
   * @return the wardrobe skin, or {@code null} to keep vanilla
   */
  public static Object override(Object vanilla, Object profile) {
    if (broken || PLAYER.isEmpty()) return null;
    Object skin = cached;
    // Already our skin: hand it back without taking the build lock per frame.
    if (skin != null && vanilla == skin) return skin;
    if (!(profile instanceof GameProfile)) return null;
    // Authlib 7 (26.x) renamed GameProfile#getName to name(); calling getName()
    // directly would throw NoSuchMethodError on that runtime and take rendering
    // down with it. Reflection keeps one jar working on both.
    String name = profileName(profile);
    if (name != null && seen.add(name)) {
      System.out.println("[OneClient] wardrobe saw skin request for " + name);
    }
    if (name == null || !PLAYER.equalsIgnoreCase(name)) return null;
    skin = build(vanilla);
    if (skin != null && !applied) {
      applied = true;
      System.out.println("[OneClient] Wardrobe applied in game to " + PLAYER);
    }
    return skin;
  }

  private static synchronized Object build(Object vanilla) {
    if (cached != null) return cached;
    // 26.x names its classes instead of exposing intermediary names to mods.
    // The shape of PlayerSkin changed with it: a body/cape/elytra texture set
    // plus a PlayerModelType, built through the insecure() factory.
    if (hasClass("net.minecraft.world.entity.player.PlayerSkin")) {
      return buildModern(vanilla);
    }
    try {
      Class<?> skinClass = Class.forName("net.minecraft.class_8685");
      Class<?> idClass = Class.forName("net.minecraft.class_2960");
      Class<?> modelClass = Class.forName("net.minecraft.class_8685$class_7920");
      Constructor<?> id = idClass.getConstructor(String.class, String.class);

      boolean slim = "alex".equalsIgnoreCase(SKIN);
      // A custom body is supplied by the resource pack as custom.png.
      String constructed =
          "custom".equalsIgnoreCase(SKIN) ? "custom" : slim ? "alex" : "steve";
      Object body = id.newInstance("oneclient", TEXTURE_ROOT + constructed + ".png");
      Object cape = capeTexture(id);

      Constructor<?> skin = null;
      for (Constructor<?> candidate : skinClass.getDeclaredConstructors()) {
        Class<?>[] types = candidate.getParameterTypes();
        if (types.length == 6 && types[0] == idClass && types[4] == modelClass) {
          skin = candidate;
          break;
        }
      }
      if (skin == null) throw new IllegalStateException("no PlayerSkin(ResourceLocation, String, ResourceLocation, ResourceLocation, Model, boolean)");

      Object model = model(modelClass, slim);
      if (model == null) model = modelOf(vanilla);
      if (model == null) throw new IllegalStateException("no player model type");

      cached = skin.newInstance(body, null, cape, null, model, Boolean.FALSE);
      return cached;
    } catch (Throwable error) {
      // The self-test runs before a player exists, so a miss there must not
      // disable the override for the whole session; a real player retries it.
      if (vanilla != null) broken = true;
      System.out.println(
          (vanilla != null ? "[OneClient] Wardrobe override unavailable on this version: "
              : "[OneClient] Wardrobe not ready yet: ") + error);
      return null;
    }
  }

  private static String profileName(Object profile) {
    for (String accessor : new String[] {"getName", "name"}) {
      try {
        java.lang.reflect.Method method = profile.getClass().getMethod(accessor);
        Object value = method.invoke(profile);
        if (value instanceof String) return (String) value;
      } catch (Throwable ignored) {
        // Try the other accessor.
      }
    }
    return null;
  }

  private static boolean hasClass(String name) {
    try {
      Class.forName(name, false, Cosmetics.class.getClassLoader());
      return true;
    } catch (Throwable missing) {
      return false;
    }
  }

  /** The 26.x player skin: textures are ClientAsset.Texture, the model is an enum. */
  private static Object buildModern(Object vanilla) {
    try {
      Class<?> skinClass = Class.forName("net.minecraft.world.entity.player.PlayerSkin");
      Class<?> identifierClass = Class.forName("net.minecraft.resources.Identifier");
      Class<?> textureClass = Class.forName("net.minecraft.core.ClientAsset$Texture");
      Class<?> resourceTexture = Class.forName("net.minecraft.core.ClientAsset$ResourceTexture");
      Class<?> modelClass = Class.forName("net.minecraft.world.entity.player.PlayerModelType");

      Constructor<?> texture = resourceTexture.getDeclaredConstructor(identifierClass);
      texture.setAccessible(true);

      boolean slim = "alex".equalsIgnoreCase(SKIN);
      String constructed = "custom".equalsIgnoreCase(SKIN) ? "custom" : slim ? "alex" : "steve";
      // ClientAsset.ResourceTexture builds "textures/…png" from the id itself,
      // so the id carries only the path below textures/ and no extension.
      Object body = texture.newInstance(identifier(identifierClass, "oneclient", "skins/" + constructed));
      Object cape = capeTexture(texture, identifierClass, "skins/");

      Object model = modernModel(modelClass, slim);
      if (model == null) model = modelOf(vanilla);
      if (model == null) throw new IllegalStateException("no player model type");

      try {
        java.lang.reflect.Method insecure = skinClass.getDeclaredMethod("insecure", textureClass, textureClass, textureClass, modelClass);
        insecure.setAccessible(true);
        cached = insecure.invoke(null, body, cape, null, model);
      } catch (NoSuchMethodException noFactory) {
        Constructor<?> skin = skinClass.getDeclaredConstructor(textureClass, textureClass, textureClass, modelClass, boolean.class);
        skin.setAccessible(true);
        cached = skin.newInstance(body, cape, null, model, Boolean.FALSE);
      }
      return cached;
    } catch (Throwable error) {
      if (vanilla != null) broken = true;
      System.out.println(
          (vanilla != null ? "[OneClient] Wardrobe override unavailable on this version: "
              : "[OneClient] Wardrobe not ready yet: ") + error);
      return null;
    }
  }

  private static Object capeTexture(Constructor<?> texture, Class<?> identifierClass, String root) {
    if ("none".equals(CAPE) || Cosmetics.class.getResource("/assets/oneclient/textures/skins/cape_" + CAPE + ".png") == null) {
      return null;
    }
    try {
      return texture.newInstance(identifier(identifierClass, "oneclient", root + "cape_" + CAPE));
    } catch (Exception error) {
      return null;
    }
  }

  /** Identifier's constructor is private in 26.x; the factory is public. */
  private static Object identifier(Class<?> identifierClass, String namespace, String path) throws Exception {
    try {
      java.lang.reflect.Method factory = identifierClass.getMethod("fromNamespaceAndPath", String.class, String.class);
      return factory.invoke(null, namespace, path);
    } catch (NoSuchMethodException oldShape) {
      Constructor<?> ctor = identifierClass.getDeclaredConstructor(String.class, String.class);
      ctor.setAccessible(true);
      return ctor.newInstance(namespace, path);
    }
  }

  private static Object modernModel(Class<?> modelClass, boolean slim) {
    Object[] constants = modelClass.getEnumConstants();
    if (constants == null) return null;
    Field serialized = serializedField(modelClass);
    for (Object constant : constants) {
      String name = constant instanceof Enum ? ((Enum<?>) constant).name() : String.valueOf(constant);
      String serializedValue = serialized == null ? "" : String.valueOf(read(serialized, constant)).toLowerCase(Locale.ROOT);
      if (slim && (name.equalsIgnoreCase("SLIM") || serializedValue.equals("slim"))) return constant;
      if (!slim && (name.equalsIgnoreCase("WIDE") || serializedValue.equals("wide"))) return constant;
    }
    for (Object constant : constants) {
      String name = constant instanceof Enum ? ((Enum<?>) constant).name() : String.valueOf(constant);
      if (!slim && !name.toUpperCase(Locale.ROOT).contains("SLIM")) return constant;
    }
    return constants.length > 0 ? constants[0] : null;
  }

  private static Object capeTexture(Constructor<?> id) {
    // The texture doubles as the catalogue: a cape exists when its PNG ships.
    if ("none".equals(CAPE) || Cosmetics.class.getResource("/assets/oneclient/textures/skins/cape_" + CAPE + ".png") == null) {
      return null;
    }
    try {
      return id.newInstance("oneclient", TEXTURE_ROOT + "cape_" + CAPE + ".png");
    } catch (Exception error) {
      return null;
    }
  }

  /**
   * The model enum's constants are renamed by obfuscation, but its serialized
   * strings are not. Match those first, then take the constant that is not
   * "slim", then fall back to declaration order (slim is first in both 1.20 and
   * the 26.x lineup).
   */
  private static Object model(Class<?> modelClass, boolean slim) {
    Object[] constants = modelClass.getEnumConstants();
    if (constants == null || constants.length == 0) return null;
    String[] wanted = slim ? new String[] {"slim"} : WIDE_NAMES;

    Field serialized = serializedField(modelClass);
    if (serialized != null) {
      String[] names = new String[constants.length];
      for (int index = 0; index < constants.length; index += 1) {
        names[index] = String.valueOf(read(serialized, constants[index])).toLowerCase(Locale.ROOT);
      }
      for (String candidate : wanted) {
        for (int index = 0; index < names.length; index += 1) {
          if (candidate.equals(names[index])) return constants[index];
        }
      }
      // Wide is simply the model that is not slim.
      if (!slim) {
        for (int index = 0; index < names.length; index += 1) {
          if (!names[index].contains("slim")) return constants[index];
        }
      }
    }
    return constants.length >= 2 ? constants[slim ? 0 : 1] : constants[0];
  }

  private static Field serializedField(Class<?> modelClass) {
    for (Field field : modelClass.getDeclaredFields()) {
      if (field.getType() == String.class && !Modifier.isStatic(field.getModifiers())) {
        field.setAccessible(true);
        return field;
      }
    }
    return null;
  }

  private static Object read(Field field, Object target) {
    try {
      return field.get(target);
    } catch (Exception error) {
      return null;
    }
  }

  /**
   * Reads the GameProfile out of whatever holds it — the player entity, or its
   * PlayerInfo — without naming the game's classes. Used by the renderer hook,
   * which has an entity but no profile argument.
   */
  public static Object profileOf(Object holder) {
    if (holder == null) return null;
    Object known = PROFILES.get(holder);
    if (known != null) return known;
    Object profile = profileOf(holder, 0);
    if (profile != null) PROFILES.put(holder, profile);
    return profile;
  }

  /** The skin this instance built, so a per-frame hook can skip the lookup. */
  public static Object cachedSkin() {
    return cached;
  }

  private static Object profileOf(Object holder, int depth) {
    if (holder == null || depth > 2) return null;
    if (holder instanceof GameProfile) return holder;
    java.lang.reflect.Field[] fields = fieldsOf(holder.getClass());
    for (java.lang.reflect.Field field : fields) {
      if (field.getType() != GameProfile.class) continue;
      try {
        Object value = field.get(holder);
        if (value != null) return value;
      } catch (Throwable ignored) {
        // Keep looking.
      }
    }
    for (java.lang.reflect.Field field : fields) {
      Class<?> type = field.getType();
      if (type.isPrimitive() || type.getName().startsWith("java.")) continue;
      try {
        Object profile = profileOf(field.get(holder), depth + 1);
        if (profile != null) return profile;
      } catch (Throwable ignored) {
        // Keep looking.
      }
    }
    return null;
  }

  private static java.lang.reflect.Field[] fieldsOf(Class<?> type) {
    java.lang.reflect.Field[] cached = FIELDS.get(type);
    if (cached != null) return cached;
    java.lang.reflect.Field[] fields = type.getDeclaredFields();
    for (java.lang.reflect.Field field : fields) {
      try {
        field.setAccessible(true);
      } catch (Throwable ignored) {
        // A field we cannot open is skipped later.
      }
    }
    FIELDS.put(type, fields);
    return fields;
  }

  /** Last resort: the model the game itself picked for this profile. */
  private static Object modelOf(Object skin) {
    if (skin == null) return null;
    try {
      for (java.lang.reflect.Method method : skin.getClass().getMethods()) {
        if (method.getParameterCount() == 0 && (method.getName().equals("e") || method.getName().equals("model"))) {
          // PlayerSkin#model(): "e" is the obfuscated accessor, "model" the
          // named one 26.x exposes.
          return method.invoke(skin);
        }
      }
    } catch (Throwable ignored) {
      // Nothing usable.
    }
    return null;
  }
}
