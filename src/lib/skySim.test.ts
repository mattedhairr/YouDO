import { describe, expect, it } from 'vitest';
import { airAt, SCENE_SKIES, skyFrame, type RGB, type SkyFrameInput } from './skySim';
import type { SceneId } from './headerScenes';
import type { SunDay } from './sunPath';

// Delhi on 26 Nov: sunrise 6:58, noon 12:08, sunset 5:24 pm.
const DAY: SunDay = { sunrise: 6.97, noon: 12.13, sunset: 17.4, latitude: 28.6, declination: (-21.1 * Math.PI) / 180 };
const W = 412;
const H = 214;
const HORIZON = 150;

const frame = (scene: SceneId, hour: number, extra: Partial<SkyFrameInput> = {}) =>
  skyFrame({ scene, hour, day: DAY, weather: 'clear', cols: 36, rows: 20, width: W, height: H, horizonY: HORIZON, sun: null, valley: 0.54, ...extra });
const at = (f: ReturnType<typeof skyFrame>, fx: number, fy: number): RGB => {
  const i = Math.min(f.cols - 1, Math.floor(fx * f.cols));
  const j = Math.min(f.rows - 1, Math.floor(fy * f.rows));
  const p = (j * f.cols + i) * 4;
  return [f.pixels[p] / 255, f.pixels[p + 1] / 255, f.pixels[p + 2] / 255];
};
const lum = (c: readonly number[]) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
const SCENES: SceneId[] = ['plains', 'himalaya', 'ghats'];

describe('the simulated sky', () => {
  it('is blue overhead at noon in every scene, with its sun shown', () => {
    for (const scene of SCENES) {
      const f = frame(scene, 12.2, { sun: { x: W * 0.54, y: 60 } });
      const top = at(f, 0.1, 0.05);
      expect(top[2]).toBeGreaterThan(top[0] + 0.1);
      expect(f.night).toBe(0);
      expect(f.sunAlpha).toBeGreaterThan(0.5);
    }
  });

  it('glows warm low down beside the setting sun', () => {
    for (const scene of SCENES) {
      const f = frame(scene, 17.35, { sun: { x: W * 0.7, y: HORIZON - 4 } });
      const low = at(f, 0.6, (HORIZON - 8) / H);
      expect(low[0]).toBeGreaterThan(low[2]);
    }
  });

  it('turns into the scene’s night after dusk, darker than any day', () => {
    for (const scene of SCENES) {
      const night = frame(scene, 20);
      const noon = frame(scene, 12.2, { sun: { x: W * 0.54, y: 60 } });
      expect(night.night).toBe(1);
      expect(lum(at(night, 0.5, 0.1))).toBeLessThan(0.08);
      expect(lum(at(noon, 0.5, 0.1))).toBeGreaterThan(lum(at(night, 0.5, 0.1)) + 0.3);
      expect(night.sunAlpha).toBe(0);
    }
  });

  it('only darkens through twilight, with no band flaring up as the stars come out', () => {
    const mean = (f: ReturnType<typeof skyFrame>) => {
      let s = 0;
      for (let p = 0; p < f.cols * f.rows; p++) s += lum([f.pixels[p * 4], f.pixels[p * 4 + 1], f.pixels[p * 4 + 2]]);
      return s / (f.cols * f.rows * 255);
    };
    for (const scene of SCENES) {
      let last = Infinity;
      for (let h = 17.4 + 0.5; h <= 17.4 + 1.5; h += 1 / 30) {
        const now = mean(frame(scene, h));
        expect(now).toBeLessThanOrEqual(last + 0.01);
        last = now;
      }
    }
  });

  it('lights the land by day and lets it go dim after sunset, never quite black', () => {
    for (const scene of SCENES) {
      const noon = frame(scene, 12.2, { sun: { x: W * 0.54, y: 60 } });
      const dusk = frame(scene, 17.4 + 0.6);
      expect(lum(noon.landLow)).toBeGreaterThan(0.8);
      expect(lum(dusk.landLow)).toBeLessThan(lum(noon.landLow) - 0.3);
      expect(lum(frame(scene, 21).landLow)).toBeGreaterThan(0.1);
    }
  });

  it('keeps the last light on the Himalayan peaks after the valleys lose it (alpenglow)', () => {
    const f = frame('himalaya', 17.47);
    expect(lum(f.landHigh)).toBeGreaterThan(lum(f.landLow));
    expect(f.landHigh[0]).toBeGreaterThan(f.landHigh[2]);
  });

  it('gives each scene its own sky', () => {
    const tops = SCENES.map((scene) => at(frame(scene, 16.5, { sun: { x: W * 0.67, y: 110 } }), 0.2, 0.3));
    for (let a = 0; a < tops.length; a++) {
      for (let b = a + 1; b < tops.length; b++) {
        expect(Math.hypot(tops[a][0] - tops[b][0], tops[a][1] - tops[b][1], tops[a][2] - tops[b][2])).toBeGreaterThan(0.02);
      }
    }
  });

  it('greys the sky on cloudy and rainy days', () => {
    const chroma = (c: RGB) => Math.max(...c) - Math.min(...c);
    const clear = at(frame('plains', 12.2, { sun: { x: W * 0.54, y: 60 } }), 0.2, 0.1);
    const cloudy = at(frame('plains', 12.2, { sun: { x: W * 0.54, y: 60 }, weather: 'cloudy' }), 0.2, 0.1);
    const rainy = at(frame('plains', 12.2, { sun: { x: W * 0.54, y: 60 }, weather: 'rainy' }), 0.2, 0.1);
    expect(chroma(cloudy)).toBeLessThan(chroma(clear));
    expect(chroma(rainy)).toBeLessThan(chroma(cloudy));
  });

  it('is the same every time for the same moment', () => {
    const a = frame('ghats', 17.3, { sun: { x: W * 0.7, y: HORIZON - 6 } });
    const b = frame('ghats', 17.3, { sun: { x: W * 0.7, y: HORIZON - 6 } });
    expect(Array.from(a.pixels)).toEqual(Array.from(b.pixels));
  });

  it('moves from morning air through the day’s to evening air', () => {
    const { dawn, day, dusk } = SCENE_SKIES.plains.air;
    expect(airAt('plains', 7.5, DAY).mie).toBeCloseTo(dawn.mie);
    expect(airAt('plains', 12.2, DAY).mie).toBeCloseTo(day.mie);
    expect(airAt('plains', 17.5, DAY).mie).toBeCloseTo(dusk.mie);
    const between = airAt('plains', 10, DAY).mie;
    expect(between).toBeLessThan(dawn.mie);
    expect(between).toBeGreaterThan(day.mie);
  });
});

describe('sunrise and sunset in each scene', () => {
  const sat = (c: RGB) => Math.max(...c) - Math.min(...c);
  it('keeps the upper sky calmer than the glow by the horizon at sunset', () => {
    for (const scene of SCENES) {
      const f = frame(scene, 17.3, { sun: { x: W * 0.85, y: 140 } });
      expect(sat(at(f, 0.3, 0.1))).toBeLessThan(sat(at(f, 0.85, 0.66)));
    }
  });

  it("turns the Himalaya's evening sky toward its slate blue, not orange", () => {
    const top = at(frame('himalaya', 17.3, { sun: { x: W * 0.85, y: 140 } }), 0.2, 0.08);
    expect(top[2]).toBeGreaterThanOrEqual(top[0]);
  });

  it('loses the warm glow in rain', () => {
    const warm = (c: RGB) => c[0] - c[2];
    const clear = at(frame('plains', 17.3, { sun: { x: W * 0.85, y: 140 } }), 0.8, 0.6);
    const rain = at(frame('plains', 17.3, { sun: { x: W * 0.85, y: 140 }, weather: 'rainy' }), 0.8, 0.6);
    expect(warm(rain)).toBeLessThan(warm(clear) * 0.5);
  });
});

describe('dusk and dawn in each scene', () => {
  // The sun's angle at an hour is what sets the twilight; minutes from sunset stand in for it here.
  const meanOf = (f: ReturnType<typeof skyFrame>) => {
    let s = 0;
    for (let p = 0; p < f.pixels.length; p += 4) s += lum([f.pixels[p], f.pixels[p + 1], f.pixels[p + 2]]);
    return s / (f.cols * f.rows * 255);
  };

  it('is blue overhead from the last hour of sun until dark, never grey or brown', () => {
    for (const scene of SCENES) {
      for (const [from, to] of [[16.4, 18.1], [6.3, 8]]) {
        for (let h = from; h <= to; h += 0.1) {
          // The bluest of three spots: one of the Ghats' clouds may be over the others.
          const f = frame(scene, h);
          const top = [0.15, 0.5, 0.95].map((x) => at(f, x, 0.05)).sort((a, b) => b[2] / b[0] - a[2] / a[0])[0];
          expect(top[2]).toBeGreaterThan(top[0] * 1.15);
        }
      }
    }
  });

  it('keeps its brightness until sunset, then only darkens', () => {
    for (const scene of SCENES) {
      const noon = meanOf(frame(scene, 12.2));
      let last = Infinity;
      for (let h = 16.2; h <= 19.2; h += 1 / 30) {
        const now = meanOf(frame(scene, h));
        expect(now).toBeLessThanOrEqual(last + 0.01);
        if (h < 17.3) expect(Math.abs(now - noon)).toBeLessThan(0.1);
        last = now;
      }
    }
  });

  it('changes gently from one minute to the next, in every weather', () => {
    for (const scene of SCENES) {
      for (const weather of ['clear', 'cloudy', 'rainy'] as const) {
        for (const [from, to] of [[5.5, 8.5], [15.8, 19.2]]) {
          let last: ReturnType<typeof skyFrame> | null = null;
          for (let h = from; h <= to; h += 1 / 60) {
            const now = frame(scene, h, { weather, cols: 12, rows: 10 });
            if (last) {
              let step = 0;
              for (let p = 0; p < now.pixels.length; p++) step = Math.max(step, Math.abs(now.pixels[p] - last.pixels[p]));
              expect(step).toBeLessThan(20);
              expect(Math.abs(lum(now.landLow) - lum(last.landLow))).toBeLessThan(0.05);
            }
            last = now;
          }
        }
      }
    }
  }, 30_000);

  it('glows where the sun went down, and where it will come up', () => {
    const warm = (c: RGB) => c[0] - c[2];
    const y = (HORIZON - 8) / H;
    for (const scene of SCENES) {
      const dusk = frame(scene, 17.4 + 0.5);
      expect(warm(at(dusk, 0.87, y))).toBeGreaterThan(warm(at(dusk, 0.1, y)) + 0.1);
      const dawn = frame(scene, 6.97 - 0.5);
      expect(warm(at(dawn, 0.2, y))).toBeGreaterThan(warm(at(dawn, 0.95, y)) + 0.1);
    }
  });
});
