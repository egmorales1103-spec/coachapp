import { mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Page } from '@playwright/test';

const FOLDER = process.env.COACHDESK_CAPTURAS ?? join(tmpdir(), 'coachdesk-recorrido');

export function captureFolder(...parts: string[]): string {
  const folder = join(FOLDER, ...parts);
  mkdirSync(folder, { recursive: true });
  return folder;
}

export async function capture(page: Page, project: string, name: string): Promise<void> {
  await page.waitForTimeout(400);
  await page.screenshot({ path: join(captureFolder(project), `${name}.png`) });
}
