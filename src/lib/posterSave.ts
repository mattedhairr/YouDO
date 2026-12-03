/**
 * Saving and sharing the poster. On Android: Save puts it in Photos
 * (Pictures/YouDO, replacing YouDO's earlier copy of the same name), Share
 * hands it to the phone's share sheet from the app's cache. On the web: Save
 * downloads it; Share uses the browser's share sheet where it can, else downloads.
 */
import { Capacitor, registerPlugin } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';

const YouDoMedia = registerPlugin<{ saveImage(options: { data: string; fileName: string }): Promise<{ uri: string }> }>('YouDoMedia');

export type SaveResult = 'saved' | 'downloaded' | 'unsupported';

function download(base64: string, fileName: string) {
  const a = document.createElement('a');
  a.href = `data:image/png;base64,${base64}`;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
}

export async function savePoster(base64: string, fileName: string): Promise<SaveResult> {
  if (!Capacitor.isNativePlatform()) {
    download(base64, fileName);
    return 'downloaded';
  }
  try {
    await YouDoMedia.saveImage({ data: base64, fileName });
    return 'saved';
  } catch (err) {
    if ((err as { code?: string })?.code === 'UNSUPPORTED') return 'unsupported';
    throw err;
  }
}

export async function sharePoster(base64: string, fileName: string, title: string): Promise<void> {
  if (Capacitor.isNativePlatform()) {
    const written = await Filesystem.writeFile({ path: fileName, data: base64, directory: Directory.Cache });
    await Share.share({ title, files: [written.uri], dialogTitle: 'Share your poster' });
    return;
  }
  const blob = await (await fetch(`data:image/png;base64,${base64}`)).blob();
  const file = new File([blob], fileName, { type: 'image/png' });
  if (navigator.canShare?.({ files: [file] })) {
    await navigator.share({ files: [file], title });
    return;
  }
  download(base64, fileName);
}
