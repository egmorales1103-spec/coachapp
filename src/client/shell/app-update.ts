const WORKER_URL = '/service-worker.js';
const ACTIVATE_MESSAGE = 'activate-update';
const CHECK_INTERVAL_MS = 60 * 60 * 1000;

export class AppUpdate {
  #registration: ServiceWorkerRegistration | null = null;
  #isReady = false;
  #isApplying = false;
  readonly #listeners = new Set<() => void>();

  readonly isReady = (): boolean => this.#isReady;

  readonly subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  };

  #refresh(): void {
    const hasPrevious = navigator.serviceWorker.controller !== null;
    const isReady = hasPrevious && Boolean(this.#registration?.waiting);
    if (isReady === this.#isReady) return;
    this.#isReady = isReady;
    for (const listener of this.#listeners) listener();
  }

  #watchInstallation(registration: ServiceWorkerRegistration): void {
    const { installing } = registration;
    installing?.addEventListener('statechange', () => this.#refresh());
  }

  async register(): Promise<void> {
    if (!('serviceWorker' in navigator)) return;
    let isControlled = navigator.serviceWorker.controller !== null;
    let isReloading = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      const isFirstControl = !isControlled && !this.#isApplying;
      isControlled = true;
      if (isFirstControl || isReloading) return;
      isReloading = true;
      window.location.reload();
    });
    const registration = await navigator.serviceWorker.register(WORKER_URL, {
      updateViaCache: 'none',
    });
    this.#registration = registration;
    this.#watchInstallation(registration);
    registration.addEventListener('updatefound', () => this.#watchInstallation(registration));
    this.#refresh();
    setInterval(() => {
      if (navigator.onLine) void registration.update();
    }, CHECK_INTERVAL_MS);
  }

  apply(): void {
    this.#isApplying = true;
    this.#registration?.waiting?.postMessage(ACTIVATE_MESSAGE);
  }
}
