import { test as base, expect, type Page } from '@playwright/test';
import { PlatformStack } from './platform-stack';

export const GABRIELA = { name: 'Gabriela Ficticia Núñez', code: 'GABR-1E1A-F1CT-1C1A' };
export const HUGO = { name: 'Hugo Ficticio Araya', code: 'HVG0-F1CT-1C10-ARAY' };

const EXPECTED_CONSOLE = [
  /status of 40[0139] /,
  /net::ERR_INTERNET_DISCONNECTED/,
  /net::ERR_CONNECTION_REFUSED/,
  /net::ERR_FAILED/,
];

interface PlatformFixtures {
  stack: PlatformStack;
  problems: string[];
}

export const test = base.extend<PlatformFixtures>({
  stack: async ({ browserName: _browserName }, use, info) => {
    const stack = await PlatformStack.start(info.outputPath('sitio'));
    await use(stack);
    await stack.stop();
  },
  baseURL: async ({ stack }, use) => {
    await use(stack.origin);
  },
  problems: [
    async ({ page }, use) => {
      const problems: string[] = [];
      page.on('pageerror', (error) => problems.push(`excepción: ${error.message}`));
      page.on('console', (message) => {
        const text = message.text();
        const isExpected = EXPECTED_CONSOLE.some((pattern) => pattern.test(text));
        if (['error', 'warning'].includes(message.type()) && !isExpected) problems.push(text);
      });
      await page.exposeFunction('reportViolation', (text: string) => {
        problems.push(`CSP: ${text}`);
      });
      await page.addInitScript(() => {
        document.addEventListener('securitypolicyviolation', (event) => {
          const { reportViolation } = globalThis as unknown as {
            reportViolation: (text: string) => void;
          };
          reportViolation(`${event.violatedDirective} ${event.blockedURI}`);
        });
      });
      await use(problems);
      expect(problems).toEqual([]);
    },
    { auto: true },
  ],
});

export { expect };

export async function acceptConsent(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Acepto y quiero entrar' }).click();
  await expect(page.getByRole('heading', { name: 'Hoy', level: 1 })).toBeVisible();
}

export async function enterWithLink(page: Page, code: string): Promise<void> {
  await page.goto(`/entrar#codigo=${code}`);
  await page.getByRole('button', { name: 'Entrar', exact: true }).click();
  await acceptConsent(page);
}

export const openSection = (page: Page, name: string): Promise<void> =>
  page
    .getByRole('navigation', { name: 'Secciones' })
    .getByRole('link', { name, exact: true })
    .click();

export const waitForWorker = (page: Page): Promise<void> =>
  page.evaluate(async () => {
    await navigator.serviceWorker.ready;
    if (navigator.serviceWorker.controller) return;
    await new Promise((resolve) =>
      navigator.serviceWorker.addEventListener('controllerchange', resolve, { once: true }),
    );
  });
