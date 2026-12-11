import { useEffect, useState } from "react";

/**
 * A player's head, cut straight out of a skin sheet. OneClient uses it as the
 * profile picture everywhere instead of initials or a generic icon.
 *
 * The head front face is the 8x8 patch at (8,8). Scaling the sheet so one skin
 * pixel is size/8 and offsetting by -size shows exactly that patch inside a
 * size x size box, so one image covers every size without a second request.
 * Old sheets are 64x32, so the vertical scale has to use their real height.
 */
export function SkinHead({
  sheet,
  size = 30,
  className = "",
  label,
}: {
  /** URL of a 64x64 skin sheet, or null for the fallback. */
  sheet: string | null;
  size?: number;
  className?: string;
  label?: string;
}) {
  const [failed, setFailed] = useState(false);
  const [height, setHeight] = useState(64);

  // Read the sheet's real height from a detached image: the element's own load
  // event can be missed when the file is already in the HTTP cache.
  useEffect(() => {
    setFailed(false);
    setHeight(64);
    if (!sheet) return;
    let alive = true;
    const image = new Image();
    image.onload = () => {
      if (alive) setHeight(image.naturalHeight || 64);
    };
    image.onerror = () => {
      if (alive) setFailed(true);
    };
    image.src = sheet;
    return () => {
      alive = false;
    };
  }, [sheet]);

  if (!sheet || failed) {
    return (
      <span
        className={`oc-head is-fallback ${className}`.trim()}
        style={{ width: size, height: size, fontSize: Math.max(10, size * 0.36) }}
        aria-hidden="true"
      >
        {label?.slice(0, 1).toUpperCase() ?? "?"}
      </span>
    );
  }

  return (
    <span
      className={`oc-head ${className}`.trim()}
      style={{
        width: size,
        height: size,
        backgroundImage: `url(${sheet})`,
        // One skin pixel is size/8; offset to the 8x8 head front at (8,8).
        backgroundSize: `${size * 8}px ${(height / 8) * size}px`,
        backgroundPosition: `${-size}px ${-size}px`,
      }}
      aria-hidden="true"
    />
  );
}
