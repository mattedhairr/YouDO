import { useEffect, useState } from 'react';
import { Capacitor } from '@capacitor/core';

/**
 * The computer layout: YouDO's website in a window at least this wide, used
 * with a mouse. Phones, tablets and the Android app keep the phone layout.
 */
export const DESKTOP_QUERY = '(min-width: 960px) and (hover: hover) and (pointer: fine)';

function matches(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  if (Capacitor.isNativePlatform()) return false;
  return window.matchMedia(DESKTOP_QUERY).matches;
}

/**
 * True while the computer layout applies; also marks <html> with `yd-desk`
 * for its styles. `enabled` false keeps the phone layout whatever the width.
 */
export function useDesktop(enabled = true): boolean {
  const [on, setOn] = useState(matches);
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia || Capacitor.isNativePlatform()) return;
    const query = window.matchMedia(DESKTOP_QUERY);
    const update = () => setOn(query.matches);
    update();
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, []);
  useEffect(() => {
    document.documentElement.classList.toggle('yd-desk', on && enabled);
  }, [on, enabled]);
  return on && enabled;
}
