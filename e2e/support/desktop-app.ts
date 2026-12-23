import { randomBytes } from 'node:crypto';
import { cpSync } from 'node:fs';
import { resolve } from 'node:path';
import { _electron, type ElectronApplication, expect, type Page } from '@playwright/test';
import type { AppApi } from '../../src/shared/ipc';
import type { Result } from '../../src/shared/result';
import type { PlatformServerProcess } from './platform-server';

const PROJECT_ROOT = resolve(import.meta.dirname, '..', '..');
const PLATFORM_VARIABLES = [
  'COACHDESK_ACCESO_CLIENTES',
  'COACHDESK_SERVIDOR_URL',
  'COACHDESK_CLAVE_INSCRIPCION',
  'COACHDESK_DATOS_FICTICIOS',
  'ELECTRON_RENDERER_URL',
];

type AppWindow = { api: AppApi };

export function unwrap<T>(result: Result<T>): T {
  if (!result.ok) throw new Error(result.errors.map(({ code }) => code).join(', '));
  return result.value;
}

function environmentFor(
  folder: string,
  server: PlatformServerProcess | null,
): Record<string, string> {
  const inherited = Object.entries(process.env).filter(
    (entry): entry is [string, string] =>
      entry[1] !== undefined && !PLATFORM_VARIABLES.includes(entry[0]),
  );
  return {
    ...Object.fromEntries(inherited),
    COACHDESK_CARPETA_DATOS: folder,
    ...(server && {
      COACHDESK_ACCESO_CLIENTES: '1',
      COACHDESK_SERVIDOR_URL: server.url,
      COACHDESK_CLAVE_INSCRIPCION: server.enrollmentKey,
    }),
  };
}

export class DesktopApp {
  readonly problems: string[] = [];
  #password = randomBytes(12).toString('base64url');
  #app: ElectronApplication | null = null;
  #page: Page | null = null;

  constructor(private readonly folder: string) {}

  copyTo(folder: string): DesktopApp {
    if (this.#app !== null) throw new Error('Cerrá la app antes de copiar su carpeta');
    cpSync(this.folder, folder, { recursive: true });
    const copy = new DesktopApp(folder);
    copy.#password = this.#password;
    return copy;
  }

  get page(): Page {
    if (this.#page === null) throw new Error('La app no está abierta');
    return this.#page;
  }

  async open(server: PlatformServerProcess | null): Promise<void> {
    const app = await _electron.launch({
      args: ['.'],
      cwd: PROJECT_ROOT,
      env: environmentFor(this.folder, server),
    });
    this.#app = app;
    const dataPath = await app.evaluate(({ app: electronApp }) => electronApp.getPath('userData'));
    if (resolve(dataPath) !== resolve(this.folder)) {
      await this.close();
      throw new Error('La prueba no quedó en su carpeta temporal');
    }
    const page = await app.firstWindow();
    page.on('pageerror', ({ message }) => this.problems.push(message));
    page.on('console', (message) => {
      if (message.type() === 'error') this.problems.push(message.text());
    });
    this.#page = page;
    await page.waitForLoadState();
  }

  async createPassword(): Promise<void> {
    const { recoveryCode } = unwrap(
      await this.page.evaluate(() => (window as unknown as AppWindow).api.startPasswordCreation()),
    );
    unwrap(
      await this.page.evaluate(
        (secrets) => (window as unknown as AppWindow).api.createPassword(secrets),
        {
          password: this.#password,
          passwordRepeat: this.#password,
          recoveryCodeConfirmation: recoveryCode,
        },
      ),
    );
    await this.page.reload();
    await this.#waitUntilOpen();
  }

  async unlock(): Promise<void> {
    await this.page.getByLabel('Contraseña', { exact: true }).fill(this.#password);
    await this.page.keyboard.press('Enter');
    await this.#waitUntilOpen();
  }

  async createClient(name: string): Promise<number> {
    const outcome = await this.page.evaluate(async (contactName) => {
      const { api } = window as unknown as AppWindow;
      const plans = await api.listPlans();
      if (!plans.ok) return plans;
      const existing = plans.value.at(0);
      const plan = existing
        ? { ok: true as const, value: existing }
        : await api.createPlan({ name: 'Mensual', amountCents: 2_500_000, currency: 'CRC' });
      if (!plan.ok) return plan;
      const contact = await api.createContact({ name: contactName });
      if (!contact.ok) return contact;
      const now = new Date();
      const pad = (value: number) => String(value).padStart(2, '0');
      const startOn = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
      const conversion = { contactId: contact.value.id, planId: plan.value.id, startOn };
      const preview = await api.previewConversion(conversion);
      if (!preview.ok) return preview;
      const converted = await api.convertToClient({
        ...conversion,
        expectedChargeCount: preview.value.charges.length,
      });
      return converted.ok ? contact : converted;
    }, name);
    return unwrap(outcome).id;
  }

  async goTo(section: string): Promise<void> {
    await this.navigation.getByRole('button', { name: section, exact: true }).click();
  }

  async openContact(name: string): Promise<void> {
    await this.goTo('Contactos');
    await this.page.getByRole('button', { name }).first().click();
    await expect(this.page.getByRole('heading', { level: 1, name })).toBeVisible();
  }

  async reloadWindow(): Promise<void> {
    if (this.#app === null) throw new Error('La app no está abierta');
    await this.#app.evaluate(({ BrowserWindow }) => {
      BrowserWindow.getAllWindows()[0]?.webContents.reload();
    });
  }

  async resize(width: number, height: number): Promise<void> {
    if (this.#app === null) throw new Error('La app no está abierta');
    await this.#app.evaluate(
      ({ BrowserWindow }, size) => {
        BrowserWindow.getAllWindows()[0]?.setContentSize(size.width, size.height);
      },
      { width, height },
    );
  }

  async closeWindow(): Promise<void> {
    if (this.#app === null) throw new Error('La app no está abierta');
    await this.#app.evaluate(({ BrowserWindow }) => {
      BrowserWindow.getAllWindows()[0]?.close();
    });
  }

  async answerFilePicker(path: string): Promise<void> {
    if (this.#app === null) throw new Error('La app no está abierta');
    await this.#app.evaluate(({ dialog }, chosen) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [chosen] });
    }, path);
  }

  async restoreAndReopen(
    server: PlatformServerProcess | null,
    confirm: () => Promise<void>,
  ): Promise<void> {
    const app = this.#app;
    if (app === null) throw new Error('La app no está abierta');
    await app.evaluate(({ app: electronApp }) => {
      electronApp.relaunch = () => undefined;
    });
    const closed = app.waitForEvent('close');
    await confirm();
    await closed;
    this.#app = null;
    this.#page = null;
    await this.open(server);
    await this.unlock();
  }

  async synchronize(): Promise<void> {
    await this.page.getByRole('button', { name: /^(Sincronizar ahora|Reintentar sinc)/ }).click();
  }

  get navigation() {
    return this.page.getByRole('navigation', { name: 'Secciones' });
  }

  async close(): Promise<void> {
    const app = this.#app;
    this.#app = null;
    this.#page = null;
    await app?.close();
  }

  async #waitUntilOpen(): Promise<void> {
    await expect(this.page.getByRole('heading', { level: 1, name: 'Inicio' })).toBeVisible();
  }
}
