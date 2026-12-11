import java.awt.BasicStroke;
import java.awt.Color;
import java.awt.Graphics2D;
import java.awt.Polygon;
import java.awt.RenderingHints;
import java.awt.image.BufferedImage;
import java.io.File;
import javax.imageio.ImageIO;

/**
 * Builds the Wardrobe textures: 64x64 skin sheets and one 64x32 cape per entry
 * in the catalogue. Run it after changing the art, then commit the PNGs.
 *
 *   javac -d .tmp/img cosmetics/tools/Img.java
 *   java -cp .tmp/img Img
 *
 * The capes are OneClient's own pixel renditions of the Minecraft capes players
 * know by name; Mojang's files are not redistributed.
 */
public final class Img {
  private static final int W = 64;
  private static final int H = 32;

  /** id, top, mid, bottom, accent, motif */
  private static final Object[][] CAPES = {
    {"migrator", 0x2b3a8f, 0x1d2a6b, 0x0b1233, 0x8fb4ff, "tri"},
    {"cherry", 0xffd7e6, 0xf6a8c5, 0xb55c85, 0xfff3f8, "petals"},
    {"anniversary", 0xd8343a, 0xa3202a, 0x4a0a10, 0xffd166, "ring"},
    {"mojang", 0xc2342c, 0x8d1f1a, 0x3a0908, 0xffd9a0, "plain"},
    {"mapmaker", 0x2f6f5e, 0x1f4a3f, 0x0a1e19, 0xa7e0c8, "checker"},
    {"common", 0x6b7280, 0x3f4551, 0x14171c, 0xd7dbe3, "plain"},
    {"founder", 0x1d1f2b, 0x12131c, 0x07080c, 0xe8c46a, "ring"},
    {"purple", 0x8a4bff, 0x5a2bb5, 0x21103f, 0xffb3ff, "heart"},
    {"turtle", 0x3f7f3a, 0x2a5a28, 0x0d1f0c, 0xc9e8a0, "shell"},
    {"realms", 0x2a8f8a, 0x1b5f5c, 0x06201f, 0x9ff2ea, "checker"},
    {"cobalt", 0x1f5fd6, 0x123f92, 0x051838, 0xb9d4ff, "stripe"},
    {"minecon2011", 0x1b3f8f, 0x122a63, 0x050d1f, 0xf2d24b, "tri"},
    {"minecon2012", 0x2f8f5f, 0x1a5e3d, 0x06190f, 0xf2e07a, "ring"},
    {"minecon2013", 0x2f7f45, 0x1d542e, 0x07170d, 0xb6f2a1, "star"},
    {"minecon2015", 0xc8323a, 0x8a1f26, 0x32080b, 0xffd7d2, "stripe"},
    {"minecon2016", 0x1f8f8f, 0x126060, 0x041c1c, 0xa8f2ef, "tri"},
    {"scrolls", 0x8a6a3a, 0x5f4826, 0x241a0c, 0xf2dfae, "ring"},
    {"translator", 0x6a3fa0, 0x472a6b, 0x170d24, 0xe6c9ff, "stripe"},
    {"snowman", 0xcfe9ff, 0x9cc4e6, 0x4a6f8f, 0xffffff, "snow"},
    {"spade", 0x2b2b2b, 0x161616, 0x000000, 0xf2f2f2, "spade"},
    {"birthday", 0xffb3c7, 0xe88aa8, 0x8f4560, 0xfff2c9, "checker"},
    {"follower", 0x1a1a24, 0x101018, 0x000000, 0x7ef2c3, "tri"},
    {"menace", 0x8f1f1f, 0x5a1010, 0x1a0303, 0xff8f8f, "bolt"},
    {"oneclient", 0x4d6cff, 0x2b4bff, 0x0b1b6b, 0xcfe0ff, "star"},
    {"crimson", 0xe06a72, 0xa52b36, 0x4a0d14, 0xffd0d4, "plain"},
    {"gold", 0xffe09a, 0xd9a441, 0x6b4710, 0xfff6d9, "plain"},
  };

  public static void main(String[] args) throws Exception {
    File cosmetics = new File(args.length > 0 ? args[0] : "cosmetics/assets");
    File web = new File(args.length > 1 ? args[1] : "web/public/brand");
    File skinOut = new File(cosmetics, "skins");
    File capeOut = new File(cosmetics, "capes");
    File webSkins = new File(web, "skins");
    File webCapes = new File(web, "capes");
    for (File dir : new File[] {skinOut, capeOut, webSkins, webCapes}) dir.mkdirs();

    for (String name : new String[] {"steve", "alex"}) {
      BufferedImage source = ImageIO.read(new File("web/public/brand/" + name + ".png"));
      if (source == null) throw new IllegalStateException("missing web/public/brand/" + name + ".png");
      BufferedImage flat = new BufferedImage(source.getWidth(), source.getHeight(), BufferedImage.TYPE_INT_ARGB);
      Graphics2D g = flat.createGraphics();
      g.drawImage(source, 0, 0, null);
      g.dispose();
      ImageIO.write(flat, "png", new File(skinOut, name + ".png"));
      ImageIO.write(flat, "png", new File(webSkins, name + ".png"));
      System.out.println("skin " + name);
    }

    for (Object[] cape : CAPES) {
      BufferedImage image = cape(
          (String) cape[0], (Integer) cape[1], (Integer) cape[2], (Integer) cape[3], (Integer) cape[4], (String) cape[5]);
      ImageIO.write(image, "png", new File(capeOut, cape[0] + ".png"));
      ImageIO.write(image, "png", new File(webCapes, cape[0] + ".png"));
      System.out.println("cape " + cape[0]);
    }
  }

  private static BufferedImage cape(String id, int top, int mid, int bottom, int accent, String motif) {
    BufferedImage image = new BufferedImage(W, H, BufferedImage.TYPE_INT_ARGB);
    for (int y = 0; y < H; y += 1) {
      int color = y < 16 ? lerp(top, mid, y / 15.0) : lerp(mid, bottom, Math.min(1.0, (y - 15) / 10.0));
      for (int x = 0; x < W; x += 1) image.setRGB(x, y, color);
    }

    BufferedImage mask = motif(motif, accent);
    for (int face = 0; face < 2; face += 1) {
      int ox = face == 0 ? 1 : 12;
      for (int y = 0; y < 16; y += 1) {
        for (int x = 0; x < 10; x += 1) {
          int pixel = mask.getRGB(x, y);
          if ((pixel >>> 24) == 0) continue;
          int under = image.getRGB(ox + x, 1 + y);
          image.setRGB(ox + x, 1 + y, blend(under, pixel));
        }
      }
      // A one-pixel shoulder binding and hem keep the edges crisp in game.
      for (int x = 0; x < 10; x += 1) image.setRGB(ox + x, 1, blend(image.getRGB(ox + x, 1), 0x66000000));
      for (int y = 0; y < 16; y += 1) {
        image.setRGB(ox, 1 + y, blend(image.getRGB(ox, 1 + y), 0x55000000));
        image.setRGB(ox + 9, 1 + y, blend(image.getRGB(ox + 9, 1 + y), 0x55000000));
      }
      for (int x = 0; x < 10; x += 1) {
        image.setRGB(ox + x, 15, blend(image.getRGB(ox + x, 15), 0x50000000));
        image.setRGB(ox + x, 16, blend(image.getRGB(ox + x, 16), 0x70000000));
      }
    }
    return image;
  }

  private static BufferedImage motif(String kind, int accent) {
    BufferedImage mask = new BufferedImage(10, 16, BufferedImage.TYPE_INT_ARGB);
    Graphics2D g = mask.createGraphics();
    g.setRenderingHint(RenderingHints.KEY_ANTIALIASING, RenderingHints.VALUE_ANTIALIAS_OFF);
    Color color = new Color(accent);
    g.setColor(color);

    switch (kind) {
      case "star":
        g.fillPolygon(star(5, 7, 4.6, 1.9));
        break;
      case "tri":
        g.fillPolygon(new Polygon(new int[] {5, 9, 1}, new int[] {2, 14, 14}, 3));
        break;
      case "stripe":
        g.fillPolygon(new Polygon(new int[] {0, 3, 10, 7}, new int[] {0, 0, 16, 16}, 4));
        break;
      case "checker":
        for (int y = 0; y < 16; y += 1) {
          for (int x = 0; x < 10; x += 1) {
            if (((x / 2) + (y / 2)) % 2 == 0) g.fillRect(x, y, 1, 1);
          }
        }
        break;
      case "heart":
        g.fillOval(1, 3, 4, 4);
        g.fillOval(5, 3, 4, 4);
        g.fillPolygon(new Polygon(new int[] {1, 9, 5}, new int[] {6, 6, 14}, 3));
        break;
      case "shell":
        g.setStroke(new BasicStroke(1f));
        g.drawOval(1, 4, 8, 6);
        g.drawOval(2, 5, 6, 4);
        g.drawLine(5, 2, 5, 14);
        break;
      case "snow":
        g.setStroke(new BasicStroke(1f));
        g.drawLine(5, 2, 5, 14);
        g.drawLine(0, 5, 10, 11);
        g.drawLine(0, 11, 10, 5);
        break;
      case "spade":
        g.fillPolygon(new Polygon(new int[] {5, 9, 6, 5, 4, 1}, new int[] {2, 9, 9, 7, 9, 9}, 6));
        g.fillRect(4, 9, 2, 5);
        break;
      case "ring":
        g.setStroke(new BasicStroke(1.4f));
        g.drawOval(2, 4, 6, 6);
        break;
      case "petals":
        g.fillOval(1, 1, 2, 2);
        g.fillOval(6, 3, 2, 2);
        g.fillOval(3, 7, 2, 2);
        g.fillOval(7, 10, 2, 2);
        g.fillOval(1, 12, 2, 2);
        break;
      case "bolt":
        g.fillPolygon(new Polygon(new int[] {8, 2, 5, 3}, new int[] {1, 9, 15, 7}, 4));
        break;
      default:
        break;
    }
    g.dispose();
    return mask;
  }

  private static Polygon star(double cx, double cy, double outer, double inner) {
    Polygon shape = new Polygon();
    for (int point = 0; point < 10; point += 1) {
      double angle = -Math.PI / 2 + point * Math.PI / 5;
      double radius = point % 2 == 0 ? outer : inner;
      shape.addPoint((int) Math.round(cx + Math.cos(angle) * radius), (int) Math.round(cy + Math.sin(angle) * radius));
    }
    return shape;
  }

  private static int lerp(int from, int to, double t) {
    int r = (int) Math.round(((from >> 16) & 0xff) + (((to >> 16) & 0xff) - ((from >> 16) & 0xff)) * t);
    int g = (int) Math.round(((from >> 8) & 0xff) + (((to >> 8) & 0xff) - ((from >> 8) & 0xff)) * t);
    int b = (int) Math.round((from & 0xff) + ((to & 0xff) - (from & 0xff)) * t);
    return 0xff000000 | (r << 16) | (g << 8) | b;
  }

  private static int blend(int under, int over) {
    int alpha = (over >>> 24) & 0xff;
    if (alpha == 0xff) return over | 0xff000000;
    double a = alpha / 255.0;
    int r = (int) Math.round(((over >> 16) & 0xff) * a + ((under >> 16) & 0xff) * (1 - a));
    int g = (int) Math.round(((over >> 8) & 0xff) * a + ((under >> 8) & 0xff) * (1 - a));
    int b = (int) Math.round((over & 0xff) * a + (under & 0xff) * (1 - a));
    return 0xff000000 | (r << 16) | (g << 8) | b;
  }
}
