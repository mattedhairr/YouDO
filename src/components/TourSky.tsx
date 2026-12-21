import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { SCENES, sceneForAccent, WIDE_HEADER, type SceneId } from '../lib/headerScenes';
import { SceneSky } from './SkyHeader';
import './tourSky.css';

/** The height the header draws a scene at (Today's card with its sky above: SkyHeader's HEIGHT.today + OFFSET). */
const BASE_HEIGHT = 214;
/** The header card's shape (width over height); a taller box zooms the land in to keep it. */
const BASE_ASPECT = 412 / BASE_HEIGHT;
/** A computer's whole window: drawn this much smaller than the window (never under a wide header's width), so it stays sharp. */
const WIDE_SCALE = 1.75;
const WIDE_WIDTH = WIDE_HEADER + 10;
const ORDER: SceneId[] = ['plains', 'himalaya', 'ghats'];
/** How long each scene stays in the crossfade, and how long the fade takes (tourSky.css). */
const HOLD_MS = 6500;

function userScene(): SceneId {
  return sceneForAccent(typeof document !== 'undefined' ? document.documentElement.dataset.accent : undefined);
}

/**
 * A scene under the real sky of this moment, drawn by the header's own code
 * (SceneSky) and scaled up to fill the box: blue by day, gold at sunset, real
 * stars at night. With `cycle` the three scenes fade slowly one into the next,
 * starting with the user's own (still under reduced motion). `wide` fills a
 * computer's window with the whole landscape.
 */
export default function TourSky({ className = '', cycle = false, wide = false, children }: { className?: string; cycle?: boolean; wide?: boolean; children?: ReactNode }) {
  const boxRef = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState({ w: 0, h: 0 });
  const first = userScene();
  const order = [first, ...ORDER.filter((id) => id !== first)];
  const [index, setIndex] = useState(0);

  useLayoutEffect(() => {
    const el = boxRef.current;
    if (!el) return undefined;
    const measure = () => {
      const r = el.getBoundingClientRect();
      setBox({ w: Math.round(r.width), h: Math.round(r.height) });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!cycle || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return undefined;
    const timer = window.setInterval(() => setIndex((i) => (i + 1) % ORDER.length), HOLD_MS);
    return () => window.clearInterval(timer);
  }, [cycle]);

  // Draw at the header's own size, then scale up (or down) to fill the box.
  const scale = box.h <= 0 ? 1 : wide ? Math.min(WIDE_SCALE, box.w / WIDE_WIDTH) : box.h / BASE_HEIGHT;
  const height = wide ? Math.max(1, Math.ceil(box.h / scale)) : BASE_HEIGHT;
  const width = Math.max(1, Math.round(box.w / scale));
  const zoom = box.h > 0 && !wide ? Math.min(2.2, Math.max(1, BASE_ASPECT / (box.w / box.h))) : 1;
  const shown = cycle ? order : [first];
  return (
    <div ref={boxRef} className={`tour-sky ${className}`}>
      {box.w > 0 && shown.map((id, i) => (
        <div
          key={id}
          className={`tour-sky-layer${i === index % shown.length ? ' is-on' : ''}`}
          style={{ width, height, transform: `scale(${scale})` } as CSSProperties}
          aria-hidden
        >
          <SceneSky sceneId={id} width={width} height={height} zoom={zoom} />
        </div>
      ))}
      {cycle && (
        <div className="tour-sky-name" aria-hidden>
          {shown.map((id, i) => <span key={id} className={i === index % shown.length ? 'is-on' : ''}>{SCENES[id].name}</span>)}
        </div>
      )}
      {children}
    </div>
  );
}
