import { useEffect } from 'react';

export function useWakeLock(): void {
  useEffect(() => {
    if (!('wakeLock' in navigator)) return;
    let lock: WakeLockSentinel | null = null;
    let isActive = true;

    const request = async () => {
      if (document.visibilityState !== 'visible') return;
      try {
        const acquired = await navigator.wakeLock.request('screen');
        if (isActive) lock = acquired;
        else await acquired.release();
      } catch (error) {
        if (!(error instanceof DOMException)) throw error;
        console.warn('La pantalla puede apagarse: el sistema no permitió mantenerla encendida.');
      }
    };
    const renew = () => void request();

    renew();
    document.addEventListener('visibilitychange', renew);
    return () => {
      isActive = false;
      document.removeEventListener('visibilitychange', renew);
      void lock?.release();
    };
  }, []);
}
