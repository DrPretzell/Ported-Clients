import { useEffect, useRef, useState } from "react";
import { IdleAnimation, SkinViewer } from "skinview3d";

/**
 * The 3D preview, built on skinview3d.
 *
 * The old preview assembled boxes from CSS faces. It had no real depth, the
 * hat layer covered the face, and a 64x32 skin looked like a flat paper doll.
 * skinview3d loads the sheet as a texture, builds the vanilla player model,
 * handles 64x32 and slim skins, and draws the cape on the back. OrbitControls
 * turns the model with a mouse or a finger; autoRotate is the Spin toggle.
 */
export function SkinStage({
  skin,
  cape,
  slim = false,
  spin = true,
  hint,
  className = "",
}: {
  skin: string;
  cape: string | null;
  slim?: boolean;
  spin?: boolean;
  hint?: string;
  className?: string;
}) {
  const host = useRef<HTMLDivElement>(null);
  const viewer = useRef<SkinViewer | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const node = host.current;
    if (!node) return;
    const canvas = document.createElement("canvas");
    canvas.className = "oc3d-canvas";
    node.appendChild(canvas);

    const box = node.getBoundingClientRect();
    const viewer3d = new SkinViewer({
      canvas,
      width: Math.max(1, Math.round(box.width)),
      height: Math.max(1, Math.round(box.height)),
      pixelRatio: "match-device",
      enableControls: true,
      zoom: 0.84,
      fov: 46,
    });
    viewer3d.autoRotate = false;
    viewer3d.autoRotateSpeed = 0.7;
    viewer3d.controls.enableZoom = false;
    viewer3d.controls.enablePan = false;
    viewer3d.controls.enableDamping = true;
    viewer3d.controls.dampingFactor = 0.08;
    viewer3d.controls.rotateSpeed = 0.7;
    viewer.current = viewer3d;

    const resize = new ResizeObserver(([entry]) => {
      const width = Math.round(entry.contentRect.width);
      const height = Math.round(entry.contentRect.height);
      if (width > 0 && height > 0) viewer3d.setSize(width, height);
    });
    resize.observe(node);

    // A preview below the fold should not keep a WebGL loop awake.
    let visible = true;
    const observer = new IntersectionObserver(
      ([entry]) => {
        visible = entry.isIntersecting;
        viewer3d.renderPaused = !visible;
      },
      { threshold: 0.02 },
    );
    observer.observe(node);

    return () => {
      resize.disconnect();
      observer.disconnect();
      viewer.current = null;
      viewer3d.dispose();
      canvas.remove();
    };
  }, []);

  useEffect(() => {
    const view = viewer.current;
    if (!view || !skin) return;
    let alive = true;
    setFailed(false);
    // `loadSkin` resolves for URL sources; a texture source is applied at once.
    const loading = view.loadSkin(skin, { model: slim ? "slim" : "auto-detect" });
    if (loading) {
      loading.catch(() => {
        if (!alive) return;
        setFailed(true);
        // A blocked remote sheet must not leave an empty preview. The same
        // built-in body the Wardrobe falls back to is always local.
        view.loadSkin(slim ? "/brand/skins/alex.png" : "/brand/skins/steve.png", {
          model: slim ? "slim" : "default",
        });
      });
    }
    return () => {
      alive = false;
    };
  }, [skin, slim]);

  useEffect(() => {
    const view = viewer.current;
    if (!view) return;
    if (cape) {
      view.loadCape(cape).catch(() => view.loadCape(null));
    } else {
      view.loadCape(null);
    }
  }, [cape]);

  useEffect(() => {
    const view = viewer.current;
    if (!view) return;
    const reduce =
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    view.autoRotate = spin && !reduce;
    view.animation = reduce ? null : new IdleAnimation();
  }, [spin]);

  return (
    <div
      className={`oc3d-stage is-interactive ${className}`.trim()}
      role="img"
      aria-label="Player model, drag to turn"
    >
      <span className="oc3d-shadow" aria-hidden="true" />
      <div className="oc3d-canvas-host" ref={host} aria-hidden="true" />
      {failed ? <span className="oc3d-fallback">Preview uses the built-in body</span> : null}
      {hint ? <span className="oc3d-hint">{hint}</span> : null}
    </div>
  );
}
