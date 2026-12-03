/**
 * Draws the journey poster (the gold medal) on a 1080 × 1920 canvas, from a
 * PosterView. Everything is drawn as shapes and text at full size, so it stays
 * sharp; laid out on a 378 × 672 grid and scaled up. The medal is always
 * gold; the background and ribbon follow the accent colour.
 */
import { POSTER_H, POSTER_W, type PosterView } from './poster';

const BASE_W = 378;
const K = POSTER_W / BASE_W;
const SANS = "-apple-system, BlinkMacSystemFont, 'SF Pro Display', 'Inter Variable', Inter, Roboto, system-ui, sans-serif";
const SERIF = "Georgia, 'Noto Serif', 'Times New Roman', serif";
const GOLD = ['#fbe9b7', '#d6ae6a', '#8f6b33', '#e9c983', '#b48d4f'];

export interface PosterColors {
  /** The accent (ribbon, the Y's first arm, background tint). */
  primary: string;
  /** The Y's second arm. */
  tick: string;
}

function rgb(hex: string): [number, number, number] {
  const m = hex.trim().match(/^#?([\da-f]{2})([\da-f]{2})([\da-f]{2})$/i);
  return m ? [parseInt(m[1], 16), parseInt(m[2], 16), parseInt(m[3], 16)] : [201, 164, 110];
}
const mix = (hex: string, t: number, base: [number, number, number] = [0, 0, 0]) => {
  const c = rgb(hex);
  return `rgb(${c.map((v, i) => Math.round(base[i] + (v - base[i]) * t)).join(',')})`;
};

/** The colours from the page (the accent the user chose). */
export function pageColors(): PosterColors {
  const css = getComputedStyle(document.documentElement);
  const read = (name: string, fallback: string) => {
    const v = css.getPropertyValue(name).trim();
    return /^#[\da-f]{6}$/i.test(v) ? v : fallback;
  };
  return { primary: read('--primary', '#c9a46e'), tick: read('--accent-tick', '#8fb394') };
}

function font(weight: number | string, size: number, family = SANS, style = '') {
  return `${style} ${weight} ${size * K}px ${family}`.trim();
}

/** Text with letter spacing, centred on x (canvas letterSpacing is not everywhere yet). */
function spaced(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, spacing: number) {
  const chars = [...text];
  const widths = chars.map((c) => ctx.measureText(c).width);
  const total = widths.reduce((a, b) => a + b, 0) + spacing * K * (chars.length - 1);
  let cx = x * K - total / 2;
  ctx.textAlign = 'left';
  chars.forEach((c, i) => {
    ctx.fillText(c, cx, y * K);
    cx += widths[i] + spacing * K;
  });
  ctx.textAlign = 'center';
}

/** Shrinks the font until the text fits the width. */
function fit(ctx: CanvasRenderingContext2D, text: string, weight: number, size: number, maxW: number, family = SANS, style = '') {
  let s = size;
  ctx.font = font(weight, s, family, style);
  while (s > 8 && ctx.measureText(text).width > maxW * K) {
    s -= 1;
    ctx.font = font(weight, s, family, style);
  }
  return s;
}

/** The wordmark's width on the 378 grid. */
function wordmarkWidth(ctx: CanvasRenderingContext2D, size: number): number {
  ctx.font = font(700, size);
  const ou = ctx.measureText('ou').width / K;
  ctx.font = font(800, size);
  const doW = ctx.measureText('DO').width / K;
  return size * 1.05 - size * 0.16 + ou + doW;
}

/** The app's wordmark: the two-coloured Y, then "ou" and "DO". */
function wordmark(ctx: CanvasRenderingContext2D, cx: number, cy: number, size: number, colors: PosterColors, ink: string, inkSoft: string) {
  ctx.font = font(800, size);
  const ou = ctx.measureText('ou').width / K;
  const doW = ctx.measureText('DO').width / K;
  const yW = size * 1.05;
  const total = yW - size * 0.16 + ou + doW;
  const left = cx - total / 2;
  // The Y: drawn from the app's path (viewBox 3.7 3.2 16.6 17.6), as in the header.
  const s = (size * 1.18) / 17.6;
  ctx.save();
  ctx.translate((left - 3.7 * s) * K, (cy - size * 0.62 - 3.2 * s) * K);
  ctx.scale(s * K, s * K);
  ctx.lineWidth = 2.6;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = colors.primary;
  ctx.stroke(new Path2D('M5 4.5L12 13.25V19.5'));
  ctx.strokeStyle = colors.tick;
  ctx.stroke(new Path2D('M19 4.5L12 13.25L8.9 9.6'));
  ctx.restore();
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  let x = left + yW - size * 0.16;
  ctx.font = font(700, size);
  ctx.fillStyle = inkSoft;
  ctx.fillText('ou', x * K, (cy + size * 0.36) * K);
  x += ou;
  ctx.font = font(800, size);
  ctx.fillStyle = ink;
  ctx.fillText('DO', x * K, (cy + size * 0.36) * K);
  ctx.textAlign = 'center';
  return total;
}

function medal(ctx: CanvasRenderingContext2D, x: number, y: number, colors: PosterColors) {
  // x, y: the top-left of the 250 × 300 medal box.
  const P = (px: number, py: number): [number, number] => [(x + px) * K, (y + py) * K];
  // Ribbon in the accent colour.
  const ribbon = (pts: [number, number][], fill: string) => {
    ctx.beginPath();
    pts.forEach(([px, py], i) => (i ? ctx.lineTo(...P(px, py)) : ctx.moveTo(...P(px, py))));
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
  };
  ribbon([[92, 0], [118, 0], [125, 60], [104, 60]], colors.primary);
  ribbon([[158, 0], [132, 0], [125, 60], [146, 60]], mix(colors.primary, 0.77));
  // Laurel leaves.
  ctx.fillStyle = 'rgba(201,164,110,0.85)';
  const leaf = (lx: number, ly: number, rot: number) => {
    ctx.save();
    ctx.translate(...P(lx, ly));
    ctx.rotate((rot * Math.PI) / 180);
    ctx.beginPath();
    ctx.ellipse(0, 0, 9 * K, 4 * K, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  };
  // Leaves on an arc just outside the medal, from its lower side up to its middle.
  for (const deg of [118, 134, 150, 166, 182]) {
    const a = (deg * Math.PI) / 180;
    const lx = 125 + 109 * Math.cos(a);
    const ly = 160 + 109 * Math.sin(a);
    leaf(lx, ly, deg + 70);
    leaf(250 - lx, ly, -(deg + 70));
  }
  // The gold body.
  const [cx, cy] = P(125, 160);
  const body = ctx.createLinearGradient(cx - 98 * K, cy - 98 * K, cx + 98 * K, cy + 98 * K);
  [0, 0.35, 0.6, 0.85, 1].forEach((stop, i) => body.addColorStop(stop, GOLD[i]));
  ctx.shadowColor = 'rgba(214,170,100,0.35)';
  ctx.shadowBlur = 50 * K;
  ctx.beginPath();
  ctx.arc(cx, cy, 98 * K, 0, Math.PI * 2);
  ctx.fillStyle = body;
  ctx.fill();
  ctx.shadowBlur = 0;
  ctx.shadowColor = 'transparent';
  // The dark face and its fine inner ring.
  const face = ctx.createRadialGradient(cx, cy - 30 * K, 0, cx, cy, 84 * K);
  face.addColorStop(0, '#2e2618');
  face.addColorStop(1, '#110e09');
  ctx.beginPath();
  ctx.arc(cx, cy, 84 * K, 0, Math.PI * 2);
  ctx.fillStyle = face;
  ctx.fill();
  ctx.beginPath();
  ctx.arc(cx, cy, 77 * K, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(232,200,134,0.35)';
  ctx.lineWidth = 1 * K;
  ctx.stroke();
}

function goldText(ctx: CanvasRenderingContext2D, top: number, bottom: number) {
  const g = ctx.createLinearGradient(0, top * K, 0, bottom * K);
  g.addColorStop(0, '#fff4d6');
  g.addColorStop(1, '#d2a964');
  return g;
}

/** Draws the poster. The canvas is resized to 1080 × 1920. */
export function drawPoster(canvas: HTMLCanvasElement, view: PosterView, colors: PosterColors): void {
  canvas.width = POSTER_W;
  canvas.height = POSTER_H;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const W = BASE_W;
  const cx = W / 2;
  // Background: the accent, deep and dark, brightest behind the medal.
  const bg = ctx.createRadialGradient(cx * K, 242 * K, 0, cx * K, 242 * K, 420 * K);
  bg.addColorStop(0, mix(colors.primary, 0.21));
  bg.addColorStop(0.58, mix(colors.primary, 0.095));
  bg.addColorStop(1, mix(colors.primary, 0.05));
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, POSTER_W, POSTER_H);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';

  // Wordmark and eyebrow.
  wordmark(ctx, cx, 38, 20, colors, '#ffffff', 'rgba(255,255,255,0.75)');
  ctx.fillStyle = '#e3c48f';
  ctx.font = font(700, 10.5);
  spaced(ctx, view.eyebrow.toUpperCase(), cx, 76, 2.3);

  // The medal and its heart.
  const mx = cx - 125;
  const my = 86;
  medal(ctx, mx, my, colors);
  const heartTop = my + 118;
  ctx.fillStyle = '#cdb48a';
  ctx.font = font(600, 10);
  spaced(ctx, view.heart.label.toUpperCase(), cx, heartTop + 10, 2);
  const bigSize = view.heart.isRank ? fit(ctx, view.heart.big, 800, 50, 150) : fit(ctx, view.heart.big, 800, 36, 150);
  ctx.fillStyle = goldText(ctx, heartTop + 14, heartTop + 14 + bigSize);
  ctx.font = font(800, bigSize);
  ctx.fillText(view.heart.big, cx * K, (heartTop + 14 + bigSize * 0.86) * K);
  ctx.fillStyle = '#cdb48a';
  fit(ctx, view.heart.under, 500, 10.5, 140);
  ctx.fillText(view.heart.under, cx * K, (heartTop + 14 + bigSize + 14) * K);

  // Name, detail, facts, quote.
  let y = my + 300 + 34;
  if (view.name) {
    ctx.fillStyle = '#ffffff';
    fit(ctx, view.name, 700, 30, 320);
    ctx.fillText(view.name, cx * K, y * K);
    y += 24;
  }
  if (view.detail) {
    ctx.fillStyle = 'rgba(232,220,195,0.85)';
    fit(ctx, view.detail, 500, 13.5, 320);
    ctx.fillText(view.detail, cx * K, y * K);
    y += 18;
  }
  if (view.facts.length) {
    y += 22;
    const gap = 96;
    const startX = cx - ((view.facts.length - 1) * gap) / 2;
    view.facts.forEach((f, i) => {
      const fx = (startX + i * gap) * K;
      ctx.fillStyle = '#ffffff';
      ctx.font = font(700, 19);
      ctx.fillText(f.value, fx, y * K);
      ctx.fillStyle = '#a8977a';
      ctx.font = font(600, 9.5);
      const label = f.label.toUpperCase();
      const save = ctx.textAlign;
      spaced(ctx, label, startX + i * gap, y + 17, 0.8);
      ctx.textAlign = save;
    });
    y += 17;
  }
  if (view.streakLine) {
    // "41-day streak: I studied 4h or more every day." The lead in brighter gold.
    y += 26;
    const [lead, ...rest] = view.streakLine.split(': ');
    const body = rest.join(': ');
    const size = fit(ctx, view.streakLine, 500, 11.5, 320);
    ctx.font = font(700, size);
    const leadW = ctx.measureText(`${lead}: `).width;
    ctx.font = font(500, size);
    const bodyW = ctx.measureText(body).width;
    const left = cx * K - (leadW + bodyW) / 2;
    ctx.textAlign = 'left';
    ctx.font = font(700, size);
    ctx.fillStyle = '#f0dcae';
    ctx.fillText(`${lead}: `, left, y * K);
    ctx.font = font(500, size);
    ctx.fillStyle = '#d8c8a4';
    ctx.fillText(body, left + leadW, y * K);
    ctx.textAlign = 'center';
  }
  if (view.quote) {
    y += 34;
    ctx.fillStyle = '#efe3c9';
    fit(ctx, `“${view.quote}”`, 400, 14, 320, SERIF, 'italic');
    ctx.fillText(`“${view.quote}”`, cx * K, y * K);
  }

  // Signature.
  const fy = 672 - 22;
  ctx.textAlign = 'left';
  ctx.fillStyle = '#a8977a';
  ctx.font = font(500, 10);
  ctx.fillText('Planned with', 26 * K, fy * K);
  const pw = ctx.measureText('Planned with').width / K;
  ctx.textAlign = 'center';
  const markW = wordmarkWidth(ctx, 12);
  wordmark(ctx, 26 + pw + 5 + markW / 2, fy - 4, 12, colors, '#ffffff', 'rgba(255,255,255,0.75)');
  ctx.textAlign = 'right';
  ctx.fillStyle = '#a8977a';
  ctx.font = font(500, 10);
  ctx.fillText('youdo-app.vercel.app', (W - 26) * K, fy * K);
  ctx.textAlign = 'center';
}

/** The poster as a PNG, base64 without the data: prefix. */
export function posterPngBase64(canvas: HTMLCanvasElement): string {
  return canvas.toDataURL('image/png').replace(/^data:image\/png;base64,/, '');
}
