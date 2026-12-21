import { useOwnPhotoHeader } from './useOwnPhotoHeader';

/** The scene's land along the foot of the window, behind the page: a short page ends in it instead of a blank. */
export default function DeskScene() {
  return useOwnPhotoHeader() ? null : <div className="desk-scene" aria-hidden="true" />;
}
