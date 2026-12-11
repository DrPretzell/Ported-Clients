import { useEffect, useState } from "react";
import { useBridge } from "../lib/bridgeStore";
import type { Loader } from "../lib/types";
import { useVersionArt } from "../lib/versionArt";

/**
 * OneClient's version key art. The bridge serves the same manifest as the Rust
 * launcher (`26.1` -> Tiny Takeover, `1.21.6` -> Chase the Skies), and every
 * instance of a version shares that version's art. The generated banner below
 * is only the offline fallback; it is not the normal appearance.
 */

function hash(key: string): number {
  let value = 0x811c9dc5;
  for (let index = 0; index < key.length; index += 1) {
    value ^= key.charCodeAt(index);
    value = Math.imul(value, 0x01000193) >>> 0;
  }
  return value >>> 0;
}

function random(seed: number): () => number {
  let state = seed || 1;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

interface Art {
  from: string;
  to: string;
  accent: string;
  blocks: Array<{ x: number; y: number; w: number; h: number; o: number }>;
  ridge: Array<{ x: number; y: number }>;
}

const cache = new Map<string, Art>();

function artFor(key: string): Art {
  const cached = cache.get(key);
  if (cached) return cached;

  const seed = hash(key);
  const hue = seed % 360;
  const tilt = 8 + (seed % 24);
  const rand = random(seed);

  const art: Art = {
    from: `hsl(${hue} 46% ${20 + (seed % 8)}%)`,
    to: `hsl(${(hue + 34) % 360} 58% ${6 + (seed % 4)}%)`,
    accent: `hsl(${(hue + tilt) % 360} 88% ${64 + (seed % 10)}%)`,
    blocks: Array.from({ length: 18 }, () => {
      const size = 5 + Math.floor(rand() * 26);
      return {
        x: Math.round(rand() * 320),
        y: Math.round(rand() * 120),
        w: size,
        h: Math.round(size * (0.35 + rand() * 0.9)),
        o: 0.05 + rand() * 0.17,
      };
    }),
    ridge: Array.from({ length: 8 }, (_, index) => ({
      x: index * 48,
      y: 20 + Math.round(rand() * 80),
    })),
  };
  cache.set(key, art);
  return art;
}

export function VersionBanner({
  versionId,
  loader,
  seed,
  className = "",
}: {
  versionId: string;
  loader?: Loader;
  /** Only distinguishes the offline fallback, never the real version art. */
  seed?: string;
  className?: string;
}) {
  const { status: bridgeStatus } = useBridge();
  const versionArt = useVersionArt(versionId, bridgeStatus);
  const [imageFailed, setImageFailed] = useState(false);

  useEffect(() => {
    setImageFailed(false);
  }, [versionArt]);

  const showArt = Boolean(versionArt) && !imageFailed;
  const art = artFor(seed ? `${versionId}:${seed}` : versionId);
  const ridge = art.ridge.map((point, index) => `${index === 0 ? "M" : "L"}${point.x} ${point.y}`).join(" ");
  const ridgePath = `${ridge} L336 120 L0 120 Z`;

  return (
    <span
      className={`version-banner ${showArt ? "has-art" : ""} ${className}`.trim()}
      style={showArt ? undefined : { background: `linear-gradient(135deg, ${art.from}, ${art.to} 82%)` }}
      aria-hidden="true"
    >
      {showArt ? (
        <img
          className="version-banner-image"
          src={versionArt ?? undefined}
          alt=""
          draggable={false}
          onError={() => setImageFailed(true)}
        />
      ) : (
        <>
          <svg className="version-banner-art" viewBox="0 0 320 120" preserveAspectRatio="none">
            <path d={ridgePath} fill={art.accent} fillOpacity="0.12" />
            {art.blocks.map((block, index) => (
              <rect
                key={index}
                x={block.x}
                y={block.y}
                width={block.w}
                height={block.h}
                rx={1}
                fill={art.accent}
                fillOpacity={block.o}
              />
            ))}
          </svg>
          <span className="version-banner-glow" style={{ background: art.accent }} />
          <span className="version-banner-streak" style={{ background: art.accent }} />
          <span className="version-banner-grid" />
          <span className="version-banner-word">{versionId}</span>
        </>
      )}
      <span className="version-banner-loader">{loader === "fabric" ? "FABRIC" : "VANILLA"}</span>
    </span>
  );
}
