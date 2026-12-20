import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Cloud, CloudRain, MapPin, Moon, Sun } from 'lucide-react';
import type { AppQuote } from '../lib/appQuotes';
import { todayISO } from '../lib/dates';
import { skyProgress } from '../lib/focusSky';
import { nightStars } from '../lib/nightStars';
import {
  HEADER_BACKGROUND_EVENT,
  loadHeaderBackground,
  loadHeaderPhoto,
  type HeaderBackground,
} from '../lib/headerBackground';
import {
  dustStars,
  greeting,
  headerConstellation,
  headerStars,
  hourOf,
  lensFlare,
  mixColor,
  nightness,
  skyColors,
  softStops,
  sunState,
  upcomingDeadlines,
  type DeadlineGoal,
  type HeaderStar,
  type SkyPalettes,
} from '../lib/headerSky';
import { SCENES, sceneForAccent, sceneLand, type SceneId } from '../lib/headerScenes';
import { cssColor, SCENE_SKIES, skyFrame, type SkyFrame } from '../lib/skySim';
import { SCENE_ART } from './sceneArt';
import type { GoalNode } from '../types';
import { deviceTimeZone, formatClock, isIndiaTimeZone, loadSkyPlace, saveSkyPlace, setSkyInviteDone, SKY_PLACE_EVENT, SKY_PLACES, skyInviteDone, sunDayForPlace } from '../lib/skyPlaces';
import { loadDayWeather, nextWeather, saveDayWeather, SKY_WEATHER_EVENT, weatherButtonEnabled, weatherColors, type Weather } from '../lib/weather';
import Overlay from './Overlay';
import SkyWeather from './SkyWeather';
import { sunAltitude, type SunDay } from '../lib/sunPath';
import { hapticTick } from '../lib/haptics';
import { requestOpenStories } from './stories/openStories';
import './skyHeader.css';

export type SkyHeaderView = 'tasks' | 'goals' | 'calendar' | 'board';

interface Props {
  view: SkyHeaderView;
  /** The user's first name, or null (an offline workspace). */
  name: string | null;
  quote: AppQuote | null;
  /** The goal tree: its top-level goals' end dates feed the countdown. */
  goals: GoalNode[];
  /** Today's focus and the daily bar: today's earned stars, as on the ambient screen. */
  focusMs: number;
  /** Yesterday's focus: until sunrise the night keeps the evening's stars (nightStars.ts). */
  yesterdayFocusMs?: number;
  barHours: number;
  onOpenGuide: () => void;
}

/** Scene coordinates: the art is drawn as if the content started 36px down. */
const OFFSET = 36;
const HEIGHT = { today: 178, tab: 114 };
/** The time-lapse's length, and how long today's path stays after it. */
const REPLAY_MS = 3200;
const PATH_MS = 5200;
/** Where the time-lapse's closing line sits (scene y): under the name, above the quote. */
const PATH_LINE_Y = 122;
/** How far the page scrolls before the header has folded away. */
const FOLD_SPAN = 76;
const QUOTE_OPEN_MS = 9000;
const TITLES: Record<Exclude<SkyHeaderView, 'tasks'>, string> = { goals: 'Goals', calendar: 'Calendar', board: 'Hub' };

const rgb = (t: [number, number, number]) => `rgb(${t[0]},${t[1]},${t[2]})`;
const transparentOf = (c: string) => c.replace(/[\d.]+\)$/, '0)');

function useNow(): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    // Follow the minute; the sky moves too slowly for anything finer to show.
    const tick = () => setNow(new Date());
    const id = window.setInterval(tick, 60_000);
    const onVisible = () => {
      if (document.visibilityState === 'visible') tick();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);
  return now;
}

/** The landscape that goes with the accent (headerScenes.ts), following it when it changes. */
function useAccentScene(): SceneId {
  const read = () => sceneForAccent(document.documentElement.dataset.accent);
  const [id, setId] = useState<SceneId>(read);
  useEffect(() => {
    const watch = new MutationObserver(() => setId(read()));
    watch.observe(document.documentElement, { attributes: true, attributeFilter: ['data-accent'] });
    return () => watch.disconnect();
  }, []);
  return id;
}

function useHeaderBackground(): { prefs: HeaderBackground; photoUrl: string | null } {
  const [prefs, setPrefs] = useState(loadHeaderBackground);
  const [photoUrl, setPhotoUrl] = useState<string | null>(null);
  useEffect(() => {
    let url: string | null = null;
    let cancelled = false;
    const refresh = async () => {
      const next = loadHeaderBackground();
      setPrefs(next);
      if (next.mode !== 'photo') {
        if (url) URL.revokeObjectURL(url);
        url = null;
        setPhotoUrl(null);
        return;
      }
      const blob = await loadHeaderPhoto();
      if (cancelled) return;
      if (url) URL.revokeObjectURL(url);
      url = blob ? URL.createObjectURL(blob) : null;
      setPhotoUrl(url);
    };
    void refresh();
    const onChange = () => void refresh();
    window.addEventListener(HEADER_BACKGROUND_EVENT, onChange);
    return () => {
      cancelled = true;
      window.removeEventListener(HEADER_BACKGROUND_EVENT, onChange);
      if (url) URL.revokeObjectURL(url);
    };
  }, []);
  return { prefs, photoUrl };
}

type Pts = [number, number][];

/** A range's height at x (scene coordinates). */
function ridgeYAt(pts: Pts, x: number): number {
  for (let i = 0; i < pts.length - 1; i++) {
    const [x0, y0] = pts[i];
    const [x1, y1] = pts[i + 1];
    if (x >= x0 && x <= x1) return y0 + ((y1 - y0) * (x - x0)) / Math.max(1e-6, x1 - x0);
  }
  return pts.length ? pts[pts.length - 1][1] : Infinity;
}

interface SunPlace {
  x: number;
  y: number;
  r: number;
  state: ReturnType<typeof sunState>;
}

/** Where the sun travels: its valley (fraction of the width), its lowest line and how far it climbs. */
type SunTrack = { valley: number; base: number; span: number; ridge?: Pts };
const SKY_TRACK: SunTrack = { valley: 0.54, base: 134, span: 70 };

function sunPlacement(width: number, hour: number, day: SunDay, track: SunTrack = SKY_TRACK): SunPlace {
  const state = sunState(hour, day);
  const x = width * track.valley + state.dx * width;
  // Height on screen eases off as the sun climbs: low suns sit on the ridges, a
  // high noon sun stays in the open sky under the top row.
  // It rises from just behind the land under it (the sides stand higher than the valley), so a morning or
  // afternoon sun clears the hills and trees soon after it is up; high up it keeps the same open-sky height.
  const from = track.ridge ? Math.min(track.base, ridgeYAt(track.ridge, x) + 8) : track.base;
  const y = Math.max(track.base - track.span, from - track.span * (1 - Math.exp(-Math.max(-3, state.rise) / 30)));
  const r = 10 + (8.5 - 10) * state.elevation;
  return { x, y, r, state };
}

/**
 * Today's path across the sky (scene coordinates) for the time-lapse, and
 * where it comes out of the ranges in the morning and goes into them at night.
 */
function sunPathFor(width: number, day: SunDay, ridges: Pts[], track: SunTrack = SKY_TRACK): { d: string; rise: [number, number]; set: [number, number] } {
  const pts: [number, number][] = [];
  for (let h = day.sunrise - 0.5; h <= day.sunset + 0.5; h += 0.1) {
    const at = sunPlacement(width, h, day, track);
    pts.push([at.x, at.y]);
  }
  const above = ([x, y]: [number, number]) => y < Math.min(...ridges.map((r) => ridgeYAt(r, x)));
  const rise = pts.find(above) ?? pts[0];
  const set = [...pts].reverse().find(above) ?? pts[pts.length - 1];
  return { d: 'M' + pts.map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`).join(' L'), rise, set };
}

/** A radial glow with a Gaussian falloff (softStops): it melts into the sky with no rim. */
function SoftGlow({ id, color, peak, sigma }: { id: string; color: (alpha: number) => string; peak: number; sigma: number }) {
  return (
    <radialGradient id={id}>
      {softStops(peak, sigma).map(([offset, alpha]) => <stop key={offset} offset={offset} stopColor={color(alpha)} />)}
    </radialGradient>
  );
}

/** A lens flare's ghosts: where each sits on the line from the sun through the frame, its size, tint and strength. */
const GHOSTS: { at: number; r: number; tint: string; alpha: number; hex?: boolean; ring?: boolean }[] = [
  { at: 0.5, r: 6, tint: '255,240,220', alpha: 0.3 },
  { at: 0.95, r: 17, tint: '200,225,255', alpha: 0.16 },
  { at: 1.35, r: 24, tint: '200,180,255', alpha: 0.14, hex: true },
  { at: 1.7, r: 10, tint: '255,180,205', alpha: 0.22 },
  { at: 1.9, r: 4, tint: '255,255,255', alpha: 0.4 },
  { at: 2.1, r: 13, tint: '150,235,215', alpha: 0.16, hex: true },
  { at: 2.35, r: 38, tint: '', alpha: 1, ring: true },
];

const hexagon = (x: number, y: number, r: number) =>
  Array.from({ length: 6 }, (_, i) => {
    const a = Math.PI / 6 + (i * Math.PI) / 3;
    return `${(x + Math.cos(a) * r).toFixed(1)},${(y + Math.sin(a) * r).toFixed(1)}`;
  }).join(' ');

/**
 * The glare of a high sun, as a camera sees it: the sky washes out around it
 * and a bright core blooms, with no drawn rays. Around solar noon a lens flare
 * adds its ghosts (soft discs, hexagons, a faint rainbow ring) on the line from
 * the sun through the frame. Screen-blended, so it only ever adds light.
 */
function SunLens({ x, y, intensity, warm, flare, width, height }: {
  x: number;
  y: number;
  /** 0 none … about 0.55 at a high sun. */
  intensity: number;
  warm: number;
  /** 0–1: the lens flare (lensFlare()). */
  flare: number;
  width: number;
  height: number;
}) {
  // A low sun shines golden; a high one white.
  const light = (a: number) => {
    const w = Math.min(1, Math.max(0, warm));
    return `rgba(255,${Math.round(252 - 70 * w)},${Math.round(244 - 140 * w)},${a})`;
  };
  const cx = width / 2 + 30;
  const cy = height * 0.56;
  const strength = Math.min(1, intensity / 0.55);
  return (
    <g className="sky-lens" aria-hidden>
      <defs>
        <SoftGlow id="sky-wash" color={light} peak={0.32} sigma={0.3} />
        <SoftGlow id="sky-core" color={light} peak={0.6} sigma={0.34} />
        <filter id="sky-flare-soft" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="1.1" /></filter>
      </defs>
      <circle cx={x} cy={y} r={250} fill="url(#sky-wash)" opacity={strength.toFixed(3)} />
      <circle cx={x} cy={y} r={42} fill="url(#sky-core)" opacity={strength.toFixed(3)} />
      {flare > 0.01 && (
        <g filter="url(#sky-flare-soft)" opacity={(flare * 0.6).toFixed(3)}>
          {GHOSTS.map((g, i) => {
            const gx = x + (cx - x) * g.at;
            const gy = y + (cy - y) * g.at;
            if (g.ring) {
              return (
                <g key={i} fill="none">
                  <circle cx={gx} cy={gy} r={g.r} stroke="rgba(255,160,190,.22)" strokeWidth={5} />
                  <circle cx={gx} cy={gy} r={g.r - 4} stroke="rgba(120,230,220,.28)" strokeWidth={4} />
                </g>
              );
            }
            const fill = `rgba(${g.tint},${g.alpha})`;
            const edge = `rgba(${g.tint},${Math.min(1, g.alpha * 1.6)})`;
            return g.hex
              ? <polygon key={i} points={hexagon(gx, gy, g.r)} fill={fill} stroke={edge} strokeWidth={0.8} />
              : <circle key={i} cx={gx} cy={gy} r={g.r} fill={fill} />;
          })}
        </g>
      )}
    </g>
  );
}

/**
 * The simulated sky (skySim.ts), worked out at a fraction of the size and
 * scaled up smoothly: it is all gentle gradients.
 */
function SkyCanvas({ frame, width, height }: { frame: SkyFrame; width: number; height: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => {
    const canvas = ref.current;
    if (!canvas || typeof ImageData === 'undefined') return;
    if (canvas.width !== frame.cols) canvas.width = frame.cols;
    if (canvas.height !== frame.rows) canvas.height = frame.rows;
    canvas.getContext('2d')?.putImageData(new ImageData(frame.pixels, frame.cols, frame.rows), 0, 0);
  }, [frame]);
  return <canvas ref={ref} className="sky-canvas" style={{ width, height }} aria-hidden />;
}

/**
 * How bright the sky is behind the countdown (top right), 0–1, from the frame. The countdown's own letters
 * get a deeper shadow as it rises, so they stay readable with no dark patch painted on the sky.
 */
function countBrightness(frame: SkyFrame, width: number, height: number): number {
  let sum = 0;
  let n = 0;
  for (let j = Math.floor((66 / height) * frame.rows); j <= Math.min(frame.rows - 1, Math.floor((115 / height) * frame.rows)); j++) {
    for (let i = Math.floor(((width - 150) / width) * frame.cols); i < frame.cols; i++) {
      const p = (j * frame.cols + i) * 4;
      sum += (0.2126 * frame.pixels[p] + 0.7152 * frame.pixels[p + 1] + 0.0722 * frame.pixels[p + 2]) / 255;
      n++;
    }
  }
  return n ? Math.min(1, Math.max(0, (sum / n - 0.55) / 0.3)) : 0;
}

/** The scene: sky, sun or stars, the mountains. Coordinates as in OFFSET. */
function SkyArt({ width, height, hour, day, weather, stars, lines, dust, night, land, place, sunPathD, quoteShade, flareLevel, palettes, frame }: {
  /** A scene's five skies and the light on its land (headerScenes.ts): the fallback when the sky can't be worked out. */
  palettes: SkyPalettes;
  /** The simulated sky and the light on the land (skySim.ts), drawn under this. */
  frame: SkyFrame | null;
  /** The scene's land: its picture and where it sits (sceneLand()). */
  land: { src: string; x: number; y: number; w: number; h: number };
  width: number;
  height: number;
  hour: number;
  /** 0–1: the noon lens flare at the scene's hour. */
  flareLevel: number;
  /** The real sun's day at the chosen place (sunPath.ts). */
  day: SunDay;
  weather: Weather;
  stars: HeaderStar[];
  lines: [HeaderStar, HeaderStar][];
  dust: { x: number; y: number; opacity: number }[];
  night: number;
  place: SunPlace;
  /** Today's path of the sun, drawn after the time-lapse. */
  sunPathD?: string | null;
  /** A calm band of mist behind the quote, at the foot of the scene. */
  quoteShade?: boolean;
}) {
  const colors = useMemo(() => weatherColors(skyColors(hour, day, palettes), weather, night), [hour, day, weather, night, palettes]);
  // Behind cloud the sun is a dim glow and only a few stars show; in rain neither does.
  const sunShows = weather === 'clear' ? 1 : weather === 'cloudy' ? 0.3 : 0;
  const starsShow = weather === 'clear' ? 1 : weather === 'cloudy' ? 0.3 : 0;
  const sun = place.state;
  const sunX = place.x;
  const sunY = place.y;
  // The sun's glare follows its height through the day: none at rising and
  // setting, a soft wash as it climbs, most at noon, with a lens flare then.
  const lens = weather === 'clear' ? 0.55 * Math.pow(Math.min(1, Math.max(0, (sun.elevation - 0.25) / 0.75)), 1.5) : 0;
  const flare = weather === 'clear' ? flareLevel : 0;
  const sunR = place.r;
  // High in the sky the sun is white with a soft daylight bloom; low, warm with a corona.
  const daylight = Math.min(1, Math.max(0, (sun.elevation - 0.15) / 0.5));
  const warmth = Math.pow(sun.elevation, 0.5);
  const glow = mixColor('#ff9258', '#fff6e2', sun.elevation).replace(/,1\)$/, '');
  const discCore = mixColor('#ffe2bd', '#ffffff', warmth);
  const discRim = mixColor('#ff9c5c', '#fff3dc', warmth);
  const low = 1 - sun.elevation;
  // The simulated disc's colour, whitening as the sun climbs (the air's own colour stays for a low sun).
  // The disc is the brightest thing in the sky: the air sets its hue (gold low, white high), never its dimness
  // (a low sun's own deep orange would show as a dark ring on the glow behind it).
  const simDisc = frame ? cssColor(frame.sunColor.map((v, k, c) => { const n = v / Math.max(1e-3, ...c); const gold = n + ([1, 0.88, 0.62][k] - n) * 0.8; return gold + ([1, 0.99, 0.95][k] - gold) * daylight * 0.9; })) : '#fff';
  // A hot, pale centre: the disc always outshines the sky round it, its hue showing at the rim.
  const simCore = frame ? cssColor(frame.sunColor.map((v, k, c) => { const n = v / Math.max(1e-3, ...c); return n + ([1, 0.98, 0.9][k] - n) * 0.92; })) : '#fff';
  const top = -OFFSET - 40;
  // The light on the land, multiplied into the picture: each channel 0–1.
  const [lr, lg, lb] = (colors.land.match(/[\d.]+/g) ?? ['255', '255', '255']).slice(0, 3).map((v) => (Number(v) / 255).toFixed(3));
  const matrix = (m: readonly number[], haze?: readonly number[], a = 0) =>
    [0, 1, 2].map((k) => [0, 1, 2].map((c) => (c === k ? (m[k] * (1 - a)).toFixed(3) : '0')).join(' ') + ` 0 ${haze ? (haze[k] * a).toFixed(3) : '0'}`).join('  ') + '  0 0 0 1 0';

  return (
    <svg className="sky-art" width={width} height={height} viewBox={`0 0 ${width} ${height}`} aria-hidden>
      <defs>
        <linearGradient id="sky-grad" gradientUnits="userSpaceOnUse" x1="0" y1={OFFSET - 22} x2="0" y2={height}>
          <stop offset="0" stopColor={mixColor(colors.sky[0], '#02060f', 0.3)} />
          {colors.sky.map((c, i) => <stop key={i} offset={[0.14, 0.4, 0.72, 1][i]} stopColor={c} />)}
        </linearGradient>
        <SoftGlow id="sky-sunglow" color={(a) => `${glow},${a})`} peak={0.15} sigma={0.45} />
        <SoftGlow id="sky-horizon" color={(a) => `rgba(255,150,96,${a})`} peak={0.42} sigma={0.42} />
        <SoftGlow id="sky-simcorona" color={(a) => `rgba(255,232,178,${a})`} peak={0.75} sigma={0.4} />
        <SoftGlow id="sky-corona" color={(a) => `${glow},${a})`} peak={0.8} sigma={0.4} />
        <radialGradient id="sky-disc"><stop offset="0" stopColor={discCore} /><stop offset=".62" stopColor={discCore} /><stop offset=".87" stopColor={discRim} /><stop offset="1" stopColor={transparentOf(discRim)} /></radialGradient>
        <SoftGlow id="sky-bloom" color={(a) => `rgba(250,252,255,${a})`} peak={0.5} sigma={0.26} />
        <SoftGlow id="sky-starbloom" color={(a) => `rgba(220,230,255,${a})`} peak={0.5} sigma={0.45} />
        <linearGradient id="sky-textshade" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stopColor="rgba(0,0,0,.32)" /><stop offset=".5" stopColor="rgba(0,0,0,0)" /></linearGradient>
        <linearGradient id="sky-quoteshade" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="rgba(4,14,26,0)" /><stop offset=".45" stopColor="rgba(4,14,26,.22)" /><stop offset="1" stopColor="rgba(4,12,22,.4)" /></linearGradient>
        <filter id="sky-landlight" colorInterpolationFilters="sRGB" x="0" y="0" width="100%" height="100%">
          <feColorMatrix type="matrix" values={frame ? matrix(frame.landLow) : `${lr} 0 0 0 0  0 ${lg} 0 0 0  0 0 ${lb} 0 0  0 0 0 1 0`} />
        </filter>
        {frame && (
          <>
            {/* High ground: its own light (peaks keep the sun longest) and the haze of distance. */}
            <filter id="sky-landhigh" colorInterpolationFilters="sRGB" x="0" y="0" width="100%" height="100%">
              <feColorMatrix type="matrix" values={matrix(frame.landHigh, frame.haze, frame.hazeAmount)} />
            </filter>
            <linearGradient id="sky-landfade" gradientUnits="userSpaceOnUse" x1="0" y1={land.y + land.h * 0.15} x2="0" y2={land.y + land.h * 0.62}>
              <stop offset="0" stopColor="#fff" />
              <stop offset="1" stopColor="#000" />
            </linearGradient>
            <mask id="sky-landtop" maskUnits="userSpaceOnUse" x="0" y={top} width={width} height={height - top}>
              <rect x="0" y={top} width={width} height={height - top} fill="url(#sky-landfade)" />
            </mask>
            <radialGradient id="sky-simdisc">
              <stop offset="0" stopColor={simCore} />
              <stop offset=".45" stopColor={simCore} />
              <stop offset=".8" stopColor={simDisc} />
              <stop offset="1" stopColor={simDisc} stopOpacity="0" />
            </radialGradient>
          </>
        )}
      </defs>
      {!frame && <rect x="0" y={top} width={width} height={height - top} fill="url(#sky-grad)" />}
      {night > 0.01 && starsShow > 0 && (
        <g opacity={night * starsShow}>
          {dust.map((d, i) => <circle key={`d${i}`} cx={d.x} cy={d.y} r={0.38} fill="#fff" opacity={d.opacity} />)}
          {lines.map(([a, b], i) => <line key={`c${i}`} x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="rgba(236,214,170,.42)" strokeWidth={0.7} strokeLinecap="round" />)}
          {stars.map((s, i) => (
            <g key={`s${i}`}>
              {s.r > 0.8 && <circle cx={s.x} cy={s.y} r={s.r * 3.6} fill="url(#sky-starbloom)" opacity={s.opacity * 0.7} />}
              <circle cx={s.x} cy={s.y} r={s.r} fill={rgb(s.tint)} opacity={s.opacity} />
            </g>
          ))}
        </g>
      )}
      {frame && sun.visible && sunShows > 0 && frame.sunAlpha > 0.01 && (
        <>
          {/* High up, the sun burns white with a soft glare round it; low, the air colours it. */}
          {daylight > 0 && <ellipse cx={sunX} cy={sunY} rx={110} ry={76} fill="url(#sky-bloom)" opacity={sunShows * daylight * 0.55} />}
          {daylight < 1 && <circle cx={sunX} cy={sunY} r={sunR * 5} fill="url(#sky-simcorona)" opacity={sunShows * frame.sunAlpha * (1 - daylight * 0.8)} />}
          <ellipse cx={sunX} cy={sunY} rx={sunR * 1.15} ry={sunR * 1.15 * (0.9 + 0.1 * sun.elevation)} fill="url(#sky-simdisc)" opacity={sunShows * frame.sunAlpha} />
        </>
      )}
      {!frame && sun.visible && sunShows > 0 && (
        <g opacity={sunShows}>
          <ellipse cx={sunX} cy={sunY} rx={190} ry={120} fill="url(#sky-sunglow)" />
          {low > 0.35 && <ellipse cx={sunX} cy={sunY + 10} rx={260} ry={30} fill="url(#sky-horizon)" opacity={(low - 0.35) / 0.65} />}
          {daylight > 0 && <ellipse cx={sunX} cy={sunY} rx={150} ry={100} fill="url(#sky-bloom)" opacity={daylight} />}
          {daylight < 1 && <circle cx={sunX} cy={sunY} r={sunR * 2.6} fill="url(#sky-corona)" opacity={1 - daylight * 0.9} />}
          <ellipse cx={sunX} cy={sunY} rx={sunR * 1.15} ry={sunR * 1.15 * (0.9 + 0.1 * sun.elevation)} fill="url(#sky-disc)" />
        </g>
      )}
      {sunPathD && <path d={sunPathD} className="sky-sunpath" fill="none" stroke="rgba(255,255,255,.7)" strokeWidth={1.3} strokeDasharray="0.5 5" strokeLinecap="round" />}
      <image href={land.src} x={land.x} y={land.y} width={land.w} height={land.h} preserveAspectRatio="none" filter="url(#sky-landlight)" />
      {frame && <image href={land.src} x={land.x} y={land.y} width={land.w} height={land.h} preserveAspectRatio="none" filter="url(#sky-landhigh)" mask="url(#sky-landtop)" />}
      {/* The simulated sky has the sun's glare already: only a touch of the wash, and the noon lens flare. */}
      {sun.visible && lens > 0.005 && <SunLens x={sunX} y={sunY} intensity={frame ? lens * 0.3 : lens} warm={1 - sun.elevation} flare={flare} width={width} height={height} />}
      {quoteShade && <rect x="0" y={height - 92} width={width} height={92} fill="url(#sky-quoteshade)" />}
      <rect x="0" y={top} width={width} height={height - top} fill="url(#sky-textshade)" opacity={1 - night} />
    </svg>
  );
}

/**
 * The header of every tab in the Liquid Glass look: a small landscape whose
 * sky follows the hour (src/lib/headerSky.ts), with the YouDO mark, the date,
 * a greeting by name on Today, a countdown to the nearest goal deadline (a
 * tap shows the next) and the day's quote. Tonight's stars are today's earned
 * stars. It is a card under the status bar and scrolls away with the page
 * (its words fade as it goes). Settings → Appearance can swap the sky for
 * the user's own photo.
 */
export default function SkyHeader({ view, name, quote, goals, focusMs, yesterdayFocusMs = 0, barHours, onOpenGuide }: Props) {
  const now = useNow();
  const hour = hourOf(now);
  const dateKey = todayISO();
  const [placeId, setPlaceId] = useState(loadSkyPlace);
  useEffect(() => {
    const onPlace = () => setPlaceId(loadSkyPlace());
    window.addEventListener(SKY_PLACE_EVENT, onPlace);
    return () => window.removeEventListener(SKY_PLACE_EVENT, onPlace);
  }, []);
  const sceneId = useAccentScene();
  const sceneWeather = SCENES[sceneId].weather;
  const [dayWeather, setDayWeather] = useState<Weather>(() => loadDayWeather(dateKey, sceneWeather));
  const [weatherOn, setWeatherOn] = useState(weatherButtonEnabled);
  const [weatherFlash, setWeatherFlash] = useState<string | null>(null);
  const [inviteDone, setInviteDone] = useState(skyInviteDone);
  const [pickerOpen, setPickerOpen] = useState(false);
  // The time-lapse a tap on the sun plays: the scene's hour while it runs, then today's path.
  const [replayHour, setReplayHour] = useState<number | null>(null);
  const [pathShown, setPathShown] = useState(false);
  const replayFrame = useRef(0);
  useEffect(() => () => cancelAnimationFrame(replayFrame.current), []);
  useEffect(() => {
    if (!pathShown) return;
    const id = window.setTimeout(() => setPathShown(false), PATH_MS);
    return () => window.clearTimeout(id);
  }, [pathShown]);
  useEffect(() => {
    const onWeather = () => {
      setDayWeather(loadDayWeather(dateKey, sceneWeather));
      setWeatherOn(weatherButtonEnabled());
    };
    const onPlace = () => setInviteDone(skyInviteDone());
    onWeather();
    window.addEventListener(SKY_WEATHER_EVENT, onWeather);
    window.addEventListener(SKY_PLACE_EVENT, onPlace);
    return () => {
      window.removeEventListener(SKY_WEATHER_EVENT, onWeather);
      window.removeEventListener(SKY_PLACE_EVENT, onPlace);
    };
  }, [dateKey, sceneWeather]);
  useEffect(() => {
    if (!weatherFlash) return;
    const id = window.setTimeout(() => setWeatherFlash(null), 1600);
    return () => window.clearTimeout(id);
  }, [weatherFlash]);
  const utcOffset = -now.getTimezoneOffset() / 60;
  const day = useMemo(() => sunDayForPlace(placeId, dateKey, utcOffset), [placeId, dateKey, utcOffset]);
  const deadlines: DeadlineGoal[] = useMemo(() => upcomingDeadlines(goals, dateKey), [goals, dateKey]);
  const subtitle =
    view === 'goals'
      ? `${goals.length} ${goals.length === 1 ? 'goal' : 'goals'}${deadlines.length ? ` · ${deadlines.length} with a deadline` : ''}`
      : view === 'calendar'
        ? now.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })
        : view === 'board'
          ? 'Focus together'
          : undefined;
  const today = view === 'tasks';
  const { prefs, photoUrl } = useHeaderBackground();
  const photo = prefs.mode === 'photo' && photoUrl ? photoUrl : null;
  const palettes = SCENES[sceneId].palettes;
  const height = today ? HEIGHT.today : HEIGHT.tab;
  const rootRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(412);
  const [goalIndex, setGoalIndex] = useState(0);
  const [quoteOpen, setQuoteOpen] = useState(false);
  const [quoteExtra, setQuoteExtra] = useState(0);
  const quoteRef = useRef<HTMLParagraphElement>(null);
  const [quoteLong, setQuoteLong] = useState(false);
  const night = nightness(hour, day);
  const weather: Weather = weatherOn && !photo ? dayWeather : 'clear';
  // While the time-lapse runs the scene shows its hour; everything else keeps the real one.
  const sceneHour = replayHour ?? hour;
  const sceneNight = replayHour === null ? night : nightness(sceneHour, day);
  const skyNow = useMemo(() => weatherColors(skyColors(sceneHour, day, palettes), weather, sceneNight), [sceneHour, day, weather, sceneNight, palettes]);
  const [folded, setFolded] = useState(false);
  // A new tab sets its height at once: animating it would re-lay out the
  // page every frame while the new tab draws. Only the quote's "more" grows.
  const lastView = useRef(view);
  const viewChanged = lastView.current !== view;
  useEffect(() => {
    lastView.current = view;
  });

  useLayoutEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    const measure = () => setWidth(Math.max(280, Math.round(el.getBoundingClientRect().width)));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // Folding: as the page scrolls the header away its words fade and rise.
  // Only the words' own layer changes (opacity and transform, which the GPU
  // does alone): the sky is never restyled or repainted while scrolling.
  useEffect(() => {
    let frame = 0;
    let last = -1;
    const span = Math.max(FOLD_SPAN, height - 40);
    // The page scrolls inside #root (see index.css), not the window; any
    // scroll that carries the header is the one that folds it.
    let scroller: Element | null = null;
    const scrolled = () => (scroller ? scroller.scrollTop : window.scrollY);
    const apply = () => {
      frame = 0;
      const fold = Math.round(Math.min(1, Math.max(0, scrolled() / span)) * 500) / 500;
      if (fold === last) return;
      last = fold;
      const words = contentRef.current;
      if (words) {
        words.style.opacity = String(Math.max(0, 1 - fold * 1.8));
        words.style.transform = fold ? `translate3d(0, ${(-18 * fold).toFixed(1)}px, 0)` : '';
      }
      setFolded(fold > 0.8);
      if (fold > 0.2) setQuoteOpen(false);
    };
    const onScroll = (event: Event) => {
      const source = event.target;
      if (source instanceof Element) {
        if (!source.contains(rootRef.current)) return;
        scroller = source;
      } else {
        scroller = null;
      }
      if (!frame) frame = requestAnimationFrame(apply);
    };
    apply();
    document.addEventListener('scroll', onScroll, { capture: true, passive: true });
    return () => {
      document.removeEventListener('scroll', onScroll, { capture: true });
      cancelAnimationFrame(frame);
    };
  }, [height]);

  useEffect(() => setGoalIndex(0), [deadlines.length]);

  // A long quote: two lines until tapped; open, it folds back by itself.
  useLayoutEffect(() => {
    const p = quoteRef.current;
    if (!p) return;
    setQuoteLong(p.scrollHeight > p.clientHeight + 2 || quoteOpen);
    if (quoteOpen) {
      const twoLines = parseFloat(getComputedStyle(p).lineHeight) * 2;
      setQuoteExtra(Math.max(0, p.scrollHeight - twoLines));
    } else {
      setQuoteExtra(0);
    }
  }, [quoteOpen, quote?.text, width]);

  useEffect(() => {
    if (!quoteOpen) return;
    const id = window.setTimeout(() => setQuoteOpen(false), QUOTE_OPEN_MS);
    return () => window.clearTimeout(id);
  }, [quoteOpen]);

  // A night belongs to the evening it began in: before sunrise its stars stay (nightStars.ts).
  const nightSky = nightStars(dateKey, hour, day.sunrise, focusMs, yesterdayFocusMs);
  const progress = skyProgress(nightSky.focusMs, barHours);
  const nameBox = { right: today ? 175 : 210, top: 62, bottom: 122 };
  const nearText = (x: number, y: number) =>
    (x < nameBox.right && y > nameBox.top && y < nameBox.bottom) ||
    (today && deadlines.length > 0 && x > width - 132 && y > 62 && y < 130) ||
    (x < 135 && y > 28 && y < 56) ||
    (x > width - 126 && y > 28 && y < 56);
  const { stars, lines } = useMemo(() => {
    const list = headerStars(nightSky.dateKey, width, progress.lit, nearText);
    const valley = width * 0.54;
    const joined = headerConstellation(
      list,
      progress.constellationSize,
      (s) => !nearText(s.x, s.y) && Math.hypot(s.x - valley, s.y - 74) > 16 && s.y > 30 && s.y < 104,
    );
    return { stars: list, lines: joined };
    // nearText depends only on these.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nightSky.dateKey, width, progress.lit, progress.constellationSize, today, deadlines.length]);
  const dust = useMemo(() => dustStars(dateKey, width), [dateKey, width]);
  const sunHeight = Math.max(0, sunAltitude(day, hour));
  const land = useMemo(() => sceneLand(sceneId, width, height + OFFSET, today), [sceneId, width, height, today]);
  const ridges = useMemo(() => [land.ridge], [land]);
  const track = useMemo(() => ({ ...land.sun, ridge: land.ridge }), [land]);
  const place = useMemo(() => sunPlacement(width, sceneHour, day, track), [width, sceneHour, day, track]);
  const sunNow = useMemo(() => sunPlacement(width, hour, day, track), [width, hour, day, track]);
  const sunPath = useMemo(() => sunPathFor(width, day, ridges, track), [width, day, ridges, track]);
  const sunTappable = !photo && weather !== 'rainy' && sunNow.state.visible && replayHour === null;
  // The sky worked out from light (skySim.ts): a third of the size, a sixth while the time-lapse runs.
  const fraction = replayHour === null ? 3 : 6;
  const frame = useMemo(
    () =>
      photo
        ? null
        : skyFrame({
            scene: sceneId,
            hour: sceneHour,
            day,
            weather,
            cols: Math.max(8, Math.round(width / fraction)),
            rows: Math.max(6, Math.round((height + OFFSET) / fraction)),
            width,
            height: height + OFFSET,
            horizonY: land.y + land.h * 0.3,
            sun: place.state.visible ? { x: place.x, y: place.y } : null,
            valley: track.valley,
          }),
    [photo, sceneId, sceneHour, day, weather, width, height, fraction, land, place, track],
  );
  const daylightLeft = Math.max(0, day.sunset - hour);
  const playDay = () => {
    hapticTick();
    setPathShown(false);
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reduce) {
      setPathShown(true);
      return;
    }
    const from = day.sunrise - 0.9;
    const to = hour;
    const start = performance.now();
    const step = (now: number) => {
      const k = Math.min(1, (now - start) / REPLAY_MS);
      const eased = k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
      if (k < 1) {
        setReplayHour(from + (to - from) * eased);
        replayFrame.current = requestAnimationFrame(step);
      } else {
        setReplayHour(null);
        setPathShown(true);
        hapticTick();
      }
    };
    replayFrame.current = requestAnimationFrame(step);
  };
  /** Scene coordinates to the header's own, for words over the scene. */
  const sceneTop = (y: number) => `calc(var(--sky-top) + ${y + quoteExtra - OFFSET}px)`;

  const deadline = deadlines.length ? deadlines[goalIndex % deadlines.length] : null;
  const showInvite = !photo && placeId === 'auto' && !inviteDone && isIndiaTimeZone(deviceTimeZone());
  const WeatherIcon = weather === 'cloudy' ? Cloud : weather === 'rainy' ? CloudRain : night > 0.5 ? Moon : Sun;
  const weatherName = weather === 'cloudy' ? 'Cloudy' : weather === 'rainy' ? 'Rainy' : 'Clear';
  const dateText = now.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
  const hello = greeting(hour);
  const title = today ? name ?? 'Today' : TITLES[view];
  const kicker = today ? (name ? hello : hello.replace(/,$/, '')) : null;
  const fullHeight = height + quoteExtra;
  const scene = () =>
    photo ? (
      <img
        className="sky-photo"
        src={photo}
        alt=""
        style={{ objectPosition: `${prefs.x}% ${prefs.y}%`, opacity: prefs.opacity }}
      />
    ) : (
      <>
        <div className="sky-art-wrap" style={{ height: height + OFFSET }}>
          {frame && <SkyCanvas frame={frame} width={width} height={height + OFFSET} />}
          <SkyArt frame={frame} width={width} height={height + OFFSET} hour={hour} day={day} weather={weather} stars={stars} lines={lines} dust={dust} night={sceneNight} land={{ src: SCENE_ART[sceneId], x: land.x, y: land.y, w: land.w, h: land.h }} place={place} sunPathD={pathShown ? sunPath.d : null} quoteShade={today && Boolean(quote)} flareLevel={lensFlare(sceneHour, day)} palettes={palettes} />
          <SkyWeather weather={weather} dateKey={dateKey} width={width} height={height + OFFSET} night={night} sunLow={1 - Math.min(1, Math.max(0, sunHeight / 45))} still={folded} light={frame ? { sun: frame.sunColor, sky: frame.top, accent: SCENE_SKIES[sceneId].accent } : null} />
        </div>
      </>
    );

  const countdown = deadline && today && (
    <button
      type="button"
      className="sky-count"
      style={{ '--count-shade': frame ? countBrightness(frame, width, height + OFFSET).toFixed(2) : '0' } as React.CSSProperties}
      onClick={() => deadlines.length > 1 && setGoalIndex((i) => (i + 1) % deadlines.length)}
      aria-label={`${deadline.days} days to ${deadline.title}${deadlines.length > 1 ? '. Tap for the next goal' : ''}`}
    >
      <span className="sky-count-n">{deadline.days}</span>
      <span className="sky-count-l">{deadline.days === 1 ? 'day' : 'days'} to <b>{deadline.title}</b></span>
      {deadlines.length > 1 && (
        <span className="sky-dots" aria-hidden>
          {deadlines.map((g, i) => <i key={g.id} className={i === goalIndex % deadlines.length ? 'on' : ''} />)}
        </span>
      )}
    </button>
  );

  return (
    <>
      <header
        ref={rootRef}
        className={`sky-header ${photo ? 'has-photo' : ''}`}
        style={{ height: `calc(var(--sky-top) + ${fullHeight}px)`, transition: viewChanged ? 'none' : undefined, ['--sky-bg' as string]: photo ? '#000' : frame ? cssColor(frame.top) : skyNow.sky[0] }}
      >
        <div className="sky-scene">{scene()}</div>
        {sunTappable && (
          <button
            type="button"
            className="sky-sun-tap"
            style={{ left: sunNow.x - 24, top: sceneTop(sunNow.y - 24) }}
            onClick={playDay}
            aria-label="Play today's sky, from sunrise to now"
          />
        )}
        {pathShown && (
          <div className="sky-path-words" aria-live="polite">
            {/* One line across the middle, between the name and the quote, wherever the sun is. */}
            <span className="sky-path-left" style={{ left: '50%', top: sceneTop(PATH_LINE_Y) }}>
              <span>Rose {formatClock(day.sunrise)}</span>
              <b>
                {Math.floor(Math.round(daylightLeft * 60) / 60)}h {String(Math.round(daylightLeft * 60) % 60).padStart(2, '0')}m of daylight left
              </b>
              <span>Sets {formatClock(day.sunset)}</span>
            </span>
          </div>
        )}
        <div className="sky-content" ref={contentRef}>
          <div className="sky-top">
            <button type="button" className="sky-mark" onClick={onOpenGuide} aria-label="Open YouDO guide" title="Guide">
              {/* The box is cut to the Y's strokes, so "ouDO" sits right beside it. */}
              <svg width="20" height="21" viewBox="3.7 3.2 16.6 17.6" aria-hidden>
                <path d="M5 4.5L12 13.25V19.5" stroke="var(--primary)" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" fill="none" />
                <path d="M19 4.5L12 13.25L8.9 9.6" stroke="var(--accent-tick, var(--secondary))" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" fill="none" />
              </svg>
              <span className="sky-mark-ou">ou</span>DO
            </button>
            <div className="sky-top-right">
              {showInvite && (
                <button type="button" className="sky-invite" onClick={() => setPickerOpen(true)}>
                  <MapPin size={10} strokeWidth={2.4} aria-hidden /> Set sky
                </button>
              )}
              {weatherFlash ? <span className="sky-weather-name">{weatherFlash}</span> : <span className="sky-date">{dateText}</span>}
              {weatherOn && !photo && (
                <button
                  type="button"
                  className="sky-weather-btn"
                  onClick={() => {
                    const next = nextWeather(dayWeather);
                    saveDayWeather(dateKey, next);
                    setWeatherFlash(next === 'cloudy' ? 'Cloudy' : next === 'rainy' ? 'Rainy' : 'Clear');
                  }}
                  aria-label={`Today's weather: ${weatherName}. Tap to change`}
                >
                  <WeatherIcon key={weather + (night > 0.5 ? 'n' : 'd')} size={15} strokeWidth={2.2} aria-hidden />
                </button>
              )}
            </div>
          </div>
          <div className="sky-mid">
            <div className="sky-hello">
              {kicker && <small>{kicker}</small>}
              <h1>{title}</h1>
              {/* The computer layout shows the date here, as the Y moves to its side menu (desktop.css). */}
              {today && <span className="sky-hello-date">{now.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })}</span>}
              {!today && subtitle && <span className="sky-sub">{subtitle}</span>}
            </div>
            {countdown}
            {view === 'board' && (
              <button type="button" className="sky-stories" onClick={requestOpenStories}>
                <span aria-hidden>🏆</span> Success stories
              </button>
            )}
          </div>
          {today && quote && (
            <div className={`sky-quote ${quoteOpen ? 'is-open' : ''}`}>
              <p ref={quoteRef}>
                {quote.text}
                <span className="sky-quote-close" aria-hidden>{'”'}</span>
                {quote.author && quote.author !== 'Unknown' && <cite>{quote.author}</cite>}
              </p>
              {quoteLong && (
                <button type="button" className="sky-more" onClick={() => setQuoteOpen((open) => !open)} aria-expanded={quoteOpen}>
                  {quoteOpen ? 'less' : 'more'}
                </button>
              )}
            </div>
          )}
        </div>
      </header>
      <Overlay open={pickerOpen} onClose={() => setPickerOpen(false)} align="bottom">
        <div className="sky-picker">
          <h2>Where is your sky?</h2>
          <p>Pick your state for the real sunrise and sunset. It's worked out on the phone; no location access.</p>
          <div className="sky-picker-list">
            {SKY_PLACES.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => {
                  saveSkyPlace(p.id);
                  setSkyInviteDone();
                  setPickerOpen(false);
                }}
              >
                {p.name}
              </button>
            ))}
          </div>
          <button
            type="button"
            className="sky-picker-later"
            onClick={() => {
              setSkyInviteDone();
              setPickerOpen(false);
            }}
          >
            Not now (it stays in Settings → Appearance)
          </button>
        </div>
      </Overlay>
    </>
  );
}

/**
 * A scene's real sky at this hour, drawn exactly as the header draws it (the
 * sky worked out from light, the sun, the light on the land and real stars),
 * with no words: for the welcome screen and the guide. Clear weather; at night
 * `lit` of the day's stars show, so a new phone still sees a starry sky.
 */
export function SceneSky({ sceneId, width, height, lit = 22, zoom = 1 }: { sceneId: SceneId; width: number; height: number; lit?: number; zoom?: number }) {
  const now = useNow();
  const hour = hourOf(now);
  const dateKey = todayISO();
  const utcOffset = -now.getTimezoneOffset() / 60;
  const day = useMemo(() => sunDayForPlace(loadSkyPlace(), dateKey, utcOffset), [dateKey, utcOffset]);
  const land = useMemo(() => sceneLand(sceneId, width, height, true, zoom), [sceneId, width, height, zoom]);
  const track = useMemo(() => ({ ...land.sun, ridge: land.ridge }), [land]);
  const place = useMemo(() => sunPlacement(width, hour, day, track), [width, hour, day, track]);
  const frame = useMemo(
    () => skyFrame({
      scene: sceneId,
      hour,
      day,
      weather: 'clear',
      cols: Math.max(8, Math.round(width / 3)),
      rows: Math.max(6, Math.round(height / 3)),
      width,
      height,
      horizonY: land.y + land.h * 0.3,
      sun: place.state.visible ? { x: place.x, y: place.y } : null,
      valley: track.valley,
    }),
    [sceneId, hour, day, width, height, land, place, track],
  );
  const stars = useMemo(() => headerStars(dateKey, width, lit, () => false), [dateKey, width, lit]);
  const dust = useMemo(() => dustStars(dateKey, width), [dateKey, width]);
  return (
    <div className="sky-art-wrap" style={{ height }}>
      <SkyCanvas frame={frame} width={width} height={height} />
      <SkyArt
        frame={frame}
        width={width}
        height={height}
        hour={hour}
        day={day}
        weather="clear"
        stars={stars}
        lines={[]}
        dust={dust}
        night={nightness(hour, day)}
        land={{ src: SCENE_ART[sceneId], x: land.x, y: land.y, w: land.w, h: land.h }}
        place={place}
        sunPathD={null}
        quoteShade={false}
        flareLevel={lensFlare(hour, day)}
        palettes={SCENES[sceneId].palettes}
      />
    </div>
  );
}
