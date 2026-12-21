import { useSyncExternalStore } from 'react';
import { HEADER_BACKGROUND_EVENT, loadHeaderBackground } from '../lib/headerBackground';

const subscribe = (notify: () => void) => {
  window.addEventListener(HEADER_BACKGROUND_EVENT, notify);
  return () => window.removeEventListener(HEADER_BACKGROUND_EVENT, notify);
};
const mode = () => loadHeaderBackground().mode;

/** The header is the user's own photo, so no drawn landscape goes with it. */
export const useOwnPhotoHeader = () => useSyncExternalStore(subscribe, mode, () => 'sky') === 'photo';
