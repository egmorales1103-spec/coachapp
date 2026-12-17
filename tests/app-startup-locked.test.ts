import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { saveBackupFolder } from '../src/main/backup/settings';
import { toCopyProtection, writeVerifiedCopy } from '../src/main/backup/verified-copy';
import { createContactHandler } from '../src/main/contacts/handlers';
import { convertToClientHandler } from '../src/main/memberships/handlers';
import { createPlanHandler } from '../src/main/plans/handlers';
import { SecuritySession } from '../src/main/security/session';
import type { Result } from '../src/shared/result';

const electron = vi.hoisted(() => ({
  appData: '',
  channels: new Map<string, (event: unknown, input?: unknown) => unknown>(),
  quitHandlers: [] as Array<() => void>,
  powerEvents: [] as string[],
  errorBoxes: [] as string[],
}));

vi.mock('electron', () => {
  class FakeWindow {
    static getFocusedWindow = () => null;
    webContents = { setWindowOpenHandler: () => undefined, on: () => undefined, send: () => {} };
    on = () => undefined;
    loadFile = async () => undefined;
    loadURL = async () => undefined;
    isDestroyed = () => false;
  }
  return {
    app: {
      isPackaged: false,
      getVersion: () => '0.0.0',
      getPath: () => electron.appData,
      setPath: () => undefined,
      setName: () => undefined,
      setAppUserModelId: () => undefined,
      requestSingleInstanceLock: () => true,
      whenReady: () => Promise.resolve(),
      on: (event: string, handler: () => void) => {
        if (event === 'will-quit') electron.quitHandlers.push(handler);
      },
      quit: () => undefined,
      exit: () => undefined,
    },
    BrowserWindow: FakeWindow,
    dialog: {
      showErrorBox: (_title: string, message: string) => electron.errorBoxes.push(message),
    },
    ipcMain: {
      handle: (channel: string, handler: (event: unknown, input?: unknown) => unknown) => {
        electron.channels.set(channel, handler);
      },
    },
    powerMonitor: { on: (event: string) => electron.powerEvents.push(event) },
    shell: {},
  };
});

const PASSWORD = 'clave-de-prueba-uno';

let dataFolder: string;
let backupFolder: string;

beforeEach(() => {
  vi.resetModules();
  electron.appData = mkdtempSync(join(tmpdir(), 'coachdesk-bloqueado-'));
  electron.channels.clear();
  electron.quitHandlers = [];
  electron.powerEvents = [];
  electron.errorBoxes = [];
  dataFolder = join(electron.appData, 'coachapp-dev');
  backupFolder = join(electron.appData, 'copias');
  mkdirSync(dataFolder);
  mkdirSync(backupFolder);
});

afterEach(() => {
  for (const quit of electron.quitHandlers) quit();
  rmSync(electron.appData, { recursive: true, force: true });
});

function unwrap<T>(result: Result<T>): T {
  if (!result.ok) throw new Error(result.errors[0]?.code);
  return result.value;
}

async function call<T>(channel: string, input?: unknown): Promise<Result<T>> {
  const handler = electron.channels.get(channel);
  if (handler === undefined) throw new Error(`Canal sin registrar: ${channel}`);
  return (await handler({}, input)) as Result<T>;
}

async function launchApp(): Promise<void> {
  await import('../src/main/index');
  await vi.waitFor(() => expect(electron.channels.has('security:getState')).toBe(true));
}

async function addCopyOfAnotherInstallation(): Promise<void> {
  const folder = join(electron.appData, 'otra-instalacion');
  mkdirSync(folder);
  const session = new SecuritySession({
    folder,
    isDevelopment: true,
    kdfParams: { N: 1024, r: 8, p: 1 },
  });
  const { recoveryCode } = await session.startCreation();
  const { db, key, keyFilePath } = await session.completeCreation({
    password: PASSWORD,
    passwordRepeat: PASSWORD,
    recoveryCodeConfirmation: recoveryCode,
  });
  writeVerifiedCopy(
    db,
    join(backupFolder, 'coachapp-respaldo-2026-01-01.db'),
    toCopyProtection(key, keyFilePath),
  );
  db.close();
}

async function installWithDeletedCharges(): Promise<void> {
  const session = new SecuritySession({
    folder: dataFolder,
    isDevelopment: true,
    kdfParams: { N: 1024, r: 8, p: 1 },
  });
  const { recoveryCode } = await session.startCreation();
  const { db } = await session.completeCreation({
    password: PASSWORD,
    passwordRepeat: PASSWORD,
    recoveryCodeConfirmation: recoveryCode,
  });
  const contact = unwrap(createContactHandler(db, { name: 'Zulema Pruebalandia' }));
  const plan = unwrap(
    createPlanHandler(db, { name: 'Mensual', amountCents: 1_000_000, currency: 'CRC' }),
  );
  unwrap(
    convertToClientHandler(db, {
      contactId: contact.id,
      planId: plan.id,
      startOn: new Date().toISOString().slice(0, 10),
      expectedChargeCount: 1,
    }),
  );
  db.exec('DELETE FROM charges');
  db.close();
  saveBackupFolder(join(dataFolder, 'respaldo.json'), backupFolder);
}

describe('arrancar la app bloqueada', () => {
  it('no abre, respalda, genera ni vigila antes de desbloquear', async () => {
    await installWithDeletedCharges();
    const dataPath = join(dataFolder, 'datos.db');
    const modifiedBefore = statSync(dataPath).mtimeMs;

    await launchApp();

    expect([...electron.channels.keys()].every((name) => name.startsWith('security:'))).toBe(true);
    expect(electron.channels.size).toBe(7);
    expect(unwrap(await call('security:getState'))).toEqual({ status: 'unlock', waitSeconds: 0 });
    expect(codeOfResult(await call('security:unlock', { password: 'otra-cosa-larga' }))).toBe(
      'wrong-password',
    );
    expect(electron.channels.size).toBe(7);
    expect(readdirSync(backupFolder)).toEqual([]);
    expect(electron.powerEvents).toEqual([]);
    expect(electron.quitHandlers).toEqual([]);
    expect(existsSync(`${dataPath}-wal`)).toBe(false);
    expect(existsSync(`${dataPath}-shm`)).toBe(false);
    expect(statSync(dataPath).mtimeMs).toBe(modifiedBefore);
  });

  it('al desbloquear respalda con su clave, genera y vigila', async () => {
    await installWithDeletedCharges();
    await launchApp();

    expect(unwrap(await call('security:unlock', { password: PASSWORD }))).toEqual({
      unlocked: true,
    });

    expect(unwrap(await call<unknown[]>('contacts:list'))).toHaveLength(1);
    const charges = unwrap(await call<{ rows: unknown[] }>('charges:list', { filter: 'todos' }));
    expect(JSON.stringify(charges)).toContain('Zulema Pruebalandia');
    expect(readdirSync(backupFolder).sort()).toEqual([
      expect.stringMatching(/^coachapp-respaldo-.*\.db$/),
      expect.stringMatching(/^coachapp-respaldo-.*\.db\.clave$/),
    ]);
    expect(electron.powerEvents).toEqual(['resume', 'unlock-screen']);
    expect(electron.quitHandlers).toHaveLength(1);
    const copies = unwrap(await call<Array<{ protection: string }>>('restore:listCopies'));
    expect(copies.map((copy) => copy.protection)).toContain('this-installation');
    expect(unwrap(await call('security:getState'))).toEqual({
      status: 'unlocked',
      waitSeconds: 0,
    });
    expect(electron.errorBoxes).toEqual([]);
  });

  it('registra con su canal lo que un manejador rechaza y el error sigue igual', async () => {
    await installWithDeletedCharges();
    await launchApp();
    unwrap(await call('security:unlock', { password: PASSWORD }));

    await expect(call('backup:chooseFolder')).rejects.toThrow('showOpenDialog');

    const written = readFileSync(join(dataFolder, 'errores.log'), 'utf8');
    expect(JSON.parse(written)).toMatchObject({
      area: 'backup:chooseFolder',
      problem: 'handler-failed',
      name: 'TypeError',
    });
  });

  it('cuenta en el mismo limitador los fallos al abrir una copia de otra clave', async () => {
    await installWithDeletedCharges();
    await addCopyOfAnotherInstallation();
    await launchApp();
    unwrap(await call('security:unlock', { password: PASSWORD }));
    const copies = unwrap(
      await call<Array<{ id: string; protection: string }>>('restore:listCopies'),
    );
    const foreign = copies.find((copy) => copy.protection === 'needs-secret');

    for (let count = 0; count < 5; count += 1) {
      await call('restore:unlockCopy', { id: foreign?.id, secret: 'otra-cosa-larga' });
    }

    const state = unwrap(await call<{ waitSeconds: number }>('security:getState'));
    expect(state.waitSeconds).toBeGreaterThan(0);
  });

  it('crea la contraseña en una instalación nueva y abre la app', async () => {
    await launchApp();
    const { recoveryCode } = unwrap(await call<{ recoveryCode: string }>('security:startCreation'));

    unwrap(
      await call('security:create', {
        password: PASSWORD,
        passwordRepeat: PASSWORD,
        recoveryCodeConfirmation: recoveryCode,
      }),
    );

    expect(unwrap(await call<unknown[]>('contacts:list'))).toEqual([]);
  }, 30_000);
});

function codeOfResult(result: Result<unknown>): string | undefined {
  return result.ok ? 'ok' : result.errors[0]?.code;
}
