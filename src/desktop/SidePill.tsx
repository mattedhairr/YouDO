import { useLayoutEffect, useRef } from 'react';
import { motionAllowed } from '../hooks/useUiPrefs';
import { useLiquidLens } from '../lib/liquidLens';
import { springStep, stepLift, StretchModel } from '../lib/liquidMotion';

/*
 * The phone tab bar's glass pill (TabPill.tsx), turned upright for the side
 * menu: it lifts into a bubble, travels to the page just opened, bends what it
 * passes over and settles. The same springs; there is no dragging here.
 */
const TRAVEL_STIFFNESS = 180;
const TRAVEL_DAMPING = 2 * 0.94 * Math.sqrt(TRAVEL_STIFFNESS);
const LIFT_STIFFNESS = 250;
const LIFT_DAMPING = 20;
const MATERIAL_STIFFNESS = 1000;
const MATERIAL_DAMPING = 63.3;
const HANDOVER_START = 0.92;
const HANDOVER_TAU = 0.09;
const GLASS_RETURN_TAU = 0.05;
/** How much taller the lifted pill stands, px; it widens by a third of that share, to stay inside the menu. */
const GROW = 9;
const WIDEN = 0.35;
/** Half the phone's bend: the icons sit close to the pill's edge here, and the full one smears them. */
const BEND = 7;
const LENS_HEIGHT = 12;

const clamp01 = (n: number) => Math.max(0, Math.min(1, n));

interface Props {
  /** The open page's tab (`data-side-tab`). */
  active: string;
  /** Liquid Glass is on (Settings → Appearance): off, the pill is a plain fill that moves at once. */
  glass: boolean;
}

/** Render it inside the list of tabs, which must be positioned. */
export default function SidePill({ active, glass }: Props) {
  const pillRef = useRef<HTMLSpanElement>(null);
  const lensRef = useRef<HTMLSpanElement>(null);
  const lens = useLiquidLens();
  const engine = useRef({
    active: '', width: 0, height: 0,
    y: 0, vel: 0, to: 0, from: 0,
    up: false, lift: 0, liftVel: 0, material: 0, materialVel: 0, handover: 1, squash: 0,
    model: new StretchModel(), frame: 0, last: -1,
  });

  const tabs = () => Array.from(pillRef.current?.parentElement?.querySelectorAll<HTMLElement>('[data-side-tab]') ?? []);

  const draw = () => {
    const e = engine.current;
    const pill = pillRef.current;
    const bubble = lensRef.current;
    if (!pill || !bubble || !e.height) return;
    const grow = (GROW / e.height) * e.lift;
    const transform = `translate3d(0, ${e.y.toFixed(2)}px, 0) scale(${((1 + grow * WIDEN) * (1 - e.squash)).toFixed(4)}, ${((1 + grow) * (1 + e.squash)).toFixed(4)})`;
    const material = clamp01(e.material);
    const presence = clamp01(1 - e.handover);
    pill.style.transform = transform;
    pill.style.opacity = String(1 - material);
    bubble.style.transform = transform;
    bubble.style.opacity = presence.toFixed(3);
    bubble.style.visibility = presence > 0.002 ? 'visible' : 'hidden';
    bubble.style.setProperty('--rim', (material * clamp01((presence - 0.45) / 0.55)).toFixed(3));
    lens.setBend(BEND * material);
    // The accent rides with the pill, as on the phone.
    for (const tab of tabs()) {
      tab.style.setProperty('--pill-mix', Math.max(0, 1 - Math.abs(tab.offsetTop - e.y) / e.height).toFixed(3));
    }
  };

  /** One frame. False once everything has settled. */
  const step = (dt: number): boolean => {
    const e = engine.current;
    [e.y, e.vel] = springStep(e.y, e.vel, e.to, dt, TRAVEL_STIFFNESS, TRAVEL_DAMPING);
    const left = Math.abs(e.to - e.y);
    if (left <= (1 - HANDOVER_START) * Math.abs(e.to - e.from) || left < 0.5) e.up = false;
    const up = e.up ? 1 : 0;
    [e.lift, e.liftVel] = stepLift(e.lift, e.liftVel, up, dt, LIFT_STIFFNESS, LIFT_DAMPING);
    [e.material, e.materialVel] = stepLift(e.material, e.materialVel, up, dt, MATERIAL_STIFFNESS, MATERIAL_DAMPING);
    e.handover += (1 - up - e.handover) * (1 - Math.exp(-dt / (up ? GLASS_RETURN_TAU : HANDOVER_TAU)));
    e.squash = e.model.track(e.y, dt) * clamp01(e.material);
    const settled = !e.up && left < 0.1 && Math.abs(e.vel) < 1 && e.lift === 0 && e.material === 0 && e.handover > 0.998;
    if (settled) rest();
    draw();
    return !settled;
  };

  const rest = () => {
    const e = engine.current;
    Object.assign(e, { y: e.to, from: e.to, vel: 0, up: false, lift: 0, liftVel: 0, material: 0, materialVel: 0, handover: 1, squash: 0 });
    e.model.reset();
  };

  const start = () => {
    const e = engine.current;
    if (e.frame) return;
    e.last = -1;
    const tick = (time: number) => {
      const dt = e.last < 0 ? 0 : Math.min(0.05, (time - e.last) / 1000);
      e.last = time;
      e.frame = step(dt) ? requestAnimationFrame(tick) : 0;
    };
    e.frame = requestAnimationFrame(tick);
  };

  /** Measures the open tab and goes to it: travelling if it is another tab, else staying put on it. */
  const place = () => {
    const e = engine.current;
    const tab = tabs().find((el) => el.dataset.sideTab === active);
    if (!tab || !tab.offsetHeight) return;
    const resized = tab.offsetWidth !== e.width || tab.offsetHeight !== e.height;
    if (resized) {
      e.width = tab.offsetWidth;
      e.height = tab.offsetHeight;
      lens.setSize(e.width, e.height, LENS_HEIGHT);
      for (const el of [pillRef.current, lensRef.current]) {
        if (el) Object.assign(el.style, { width: `${e.width}px`, height: `${e.height}px` });
      }
    }
    const travels = glass && !resized && e.active !== '' && e.active !== active && motionAllowed();
    e.active = active;
    e.to = tab.offsetTop;
    if (travels) {
      e.from = e.y;
      e.up = true;
      start();
      draw();
    } else if (!e.frame) {
      rest();
      draw();
    }
  };
  const placeRef = useRef(place);
  placeRef.current = place;

  useLayoutEffect(() => { placeRef.current(); }, [active, glass]);
  // The list grows and shrinks (its two sub-lists, the menu folding to icons).
  useLayoutEffect(() => {
    const list = pillRef.current?.parentElement;
    const e = engine.current;
    if (!list) return;
    const observer = new ResizeObserver(() => placeRef.current());
    observer.observe(list);
    return () => {
      observer.disconnect();
      if (e.frame) cancelAnimationFrame(e.frame);
      e.frame = 0;
    };
  }, []);

  return (
    <>
      <span ref={pillRef} className="tab-pill desk-pill" aria-hidden="true" />
      <span
        ref={lensRef}
        className="tab-pill-lens"
        aria-hidden="true"
        style={{
          backdropFilter: `url(#${lens.id}) saturate(1.5) brightness(1.06)`,
          WebkitBackdropFilter: 'blur(1px) saturate(1.5)',
        }}
      />
      {lens.filter}
    </>
  );
}
