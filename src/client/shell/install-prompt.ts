interface InstallPromptEvent extends Event {
  prompt: () => Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

export type InstallOption = 'installed' | 'prompt' | 'ios' | 'browser-menu';

const isPromptEvent = (event: Event): event is InstallPromptEvent => 'prompt' in event;

const isStandalone = (): boolean =>
  window.matchMedia('(display-mode: standalone)').matches ||
  ('standalone' in navigator && navigator.standalone === true);

const isAppleMobile = (): boolean =>
  /iPhone|iPad|iPod/.test(navigator.userAgent) ||
  (navigator.userAgent.includes('Macintosh') && navigator.maxTouchPoints > 1);

export class InstallPrompt {
  #event: InstallPromptEvent | null = null;
  #isInstalled = false;
  readonly #listeners = new Set<() => void>();

  listen(): void {
    window.addEventListener('beforeinstallprompt', (event) => {
      if (!isPromptEvent(event)) return;
      event.preventDefault();
      this.#event = event;
      this.#notify();
    });
    window.addEventListener('appinstalled', () => {
      this.#event = null;
      this.#isInstalled = true;
      this.#notify();
    });
  }

  #notify(): void {
    for (const listener of this.#listeners) listener();
  }

  readonly subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  };

  readonly option = (): InstallOption => {
    if (this.#isInstalled || isStandalone()) return 'installed';
    if (this.#event) return 'prompt';
    return isAppleMobile() ? 'ios' : 'browser-menu';
  };

  async show(): Promise<void> {
    const event = this.#event;
    if (!event) return;
    this.#event = null;
    await event.prompt();
    this.#notify();
  }
}
