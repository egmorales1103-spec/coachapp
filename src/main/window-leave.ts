import type { BrowserWindow } from 'electron';

export function trackWindowLeave(window: BrowserWindow): () => void {
  let isClosing = false;
  let wasClosing = false;
  window.on('close', () => {
    isClosing = true;
  });
  window.webContents.on('will-prevent-unload', () => {
    wasClosing = isClosing;
    isClosing = false;
  });
  return () => {
    if (wasClosing) window.close();
    else window.webContents.reload();
  };
}
