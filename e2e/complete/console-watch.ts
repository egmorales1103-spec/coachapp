import type { Page } from '@playwright/test';

export class ConsoleWatch {
  readonly #problems: string[] = [];
  #expected: readonly RegExp[] = [];

  watch(page: Page, owner: string): void {
    page.on('pageerror', ({ message }) => this.#problems.push(`${owner}: ${message}`));
    page.on('console', (message) => {
      const text = message.text();
      if (message.type() !== 'error' || this.#expected.some((pattern) => pattern.test(text))) {
        return;
      }
      this.#problems.push(`${owner}: ${text}`);
    });
  }

  async expecting<T>(patterns: readonly RegExp[], step: () => Promise<T>): Promise<T> {
    const previous = this.#expected;
    this.#expected = [...previous, ...patterns];
    try {
      return await step();
    } finally {
      this.#expected = previous;
    }
  }

  get problems(): readonly string[] {
    return this.#problems;
  }
}

export const statusError = (status: number): RegExp => new RegExp(`status of ${status} `);
export const CONNECTION_REFUSED = /net::ERR_CONNECTION_REFUSED/;
export const CONNECTION_CUT = /net::ERR_CONNECTION_RESET/;
