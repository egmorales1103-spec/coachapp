import { type ChildProcess, spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { cp, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { _electron, type ElectronApplication, type Page } from '@playwright/test';
import type { AppApi } from '../../src/shared/ipc';
import { type ClientEvent, parseClientEvent } from '../../src/shared/platform/client-events';

const ROOT = join(import.meta.dirname, '..', '..');
const START_TIMEOUT_MS = 20_000;

interface RunningServer {
  child: ChildProcess;
  origin: string;
}

function startServer(entry: string, env: NodeJS.ProcessEnv): Promise<RunningServer> {
  const child = spawn(process.execPath, [entry], {
    cwd: ROOT,
    env: { ...process.env, ...env },
    stdio: ['ignore', 'ignore', 'inherit', 'ipc'],
    windowsHide: true,
  });
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error('El servidor tardó demasiado en arrancar'));
    }, START_TIMEOUT_MS);
    child.once('message', (message) => {
      clearTimeout(timer);
      const [origin] = (message as { urls: string[] }).urls;
      if (origin) resolve({ child, origin });
      else reject(new Error('El servidor no informó su dirección'));
    });
    child.once('exit', () => {
      clearTimeout(timer);
      reject(new Error('El servidor se cerró antes de estar listo'));
    });
  });
}

function stopServer({ child }: RunningServer): Promise<void> {
  return new Promise((resolve) => {
    if (child.exitCode !== null) {
      resolve();
      return;
    }
    child.once('exit', () => resolve());
    child.send('cerrar');
  });
}

export class PlatformStack {
  readonly clientFolder: string;
  readonly #site: string;
  readonly #data: string;
  readonly #key = randomBytes(32).toString('base64url');
  #server: RunningServer | null = null;
  #desktop: ElectronApplication | null = null;

  private constructor(site: string, data: string) {
    this.#site = site;
    this.#data = data;
    this.clientFolder = join(site, 'client');
  }

  static async start(site: string): Promise<PlatformStack> {
    await cp(join(ROOT, 'dist-plataforma'), site, { recursive: true });
    const stack = new PlatformStack(site, await mkdtemp(join(tmpdir(), 'coachdesk-recorrido-')));
    try {
      await stack.#startServer('0');
      await stack.#startDesktop();
    } catch (error) {
      await stack.stop();
      throw error;
    }
    return stack;
  }

  get origin(): string {
    if (!this.#server) throw new Error('El servidor no está encendido');
    return this.#server.origin;
  }

  async #startServer(port: string): Promise<void> {
    this.#server = await startServer(join(this.#site, 'server', 'index.js'), {
      COACHDESK_ACCESO_CLIENTES: '1',
      COACHDESK_ENTORNO: 'desarrollo',
      COACHDESK_CLAVE_INSCRIPCION: this.#key,
      COACHDESK_SERVIDOR_BASE: join(this.#data, 'plataforma.db'),
      COACHDESK_SERVIDOR_PUERTO: port,
    });
  }

  async #startDesktop(): Promise<void> {
    this.#desktop = await _electron.launch({
      args: ['.'],
      cwd: ROOT,
      env: {
        ...process.env,
        COACHDESK_DATOS_FICTICIOS: '1',
        COACHDESK_CARPETA_DATOS: join(this.#data, 'escritorio'),
        COACHDESK_ACCESO_CLIENTES: '1',
        COACHDESK_SERVIDOR_URL: this.origin,
        COACHDESK_CLAVE_INSCRIPCION: this.#key,
      },
    });
    const folder = await this.#desktop.evaluate(({ app }) => app.getPath('userData'));
    if (!folder.startsWith(this.#data)) throw new Error('El escritorio no usó la carpeta temporal');
    const window = await this.#window();
    await window.waitForLoadState();
    await this.sync();
  }

  async #window(): Promise<Page> {
    if (!this.#desktop) throw new Error('El escritorio no está abierto');
    return this.#desktop.firstWindow();
  }

  async sync(): Promise<void> {
    const window = await this.#window();
    const outcome = await window.evaluate(async () => {
      const { api } = globalThis as unknown as { api: AppApi };
      const status = await api.syncPlatform();
      return status.ok ? status.value.outcome : status.errors[0]?.message;
    });
    if (outcome !== 'synced') throw new Error(`El escritorio no sincronizó: ${outcome}`);
  }

  async readClient(name: string) {
    const window = await this.#window();
    return window.evaluate(async (clientName) => {
      const { api } = globalThis as unknown as { api: AppApi };
      const contacts = await api.listContacts();
      const contact = contacts.ok && contacts.value.find((item) => item.name === clientName);
      if (!contact) throw new Error('No existe el contacto ficticio');
      const space = await api.getClientSpace({ contactId: contact.id });
      if (!space.ok) throw new Error('No se pudo leer el espacio del cliente');
      return space.value;
    }, name);
  }

  async revoke(name: string): Promise<void> {
    const { contactId } = await this.readClient(name);
    const window = await this.#window();
    const isRevoked = await window.evaluate(async (id) => {
      const { api } = globalThis as unknown as { api: AppApi };
      return (await api.revokeClient({ contactId: id })).ok;
    }, contactId);
    if (!isRevoked) throw new Error('No se pudo retirar el acceso');
    await this.sync();
  }

  async restartServer(): Promise<void> {
    if (!this.#server) throw new Error('El servidor no está encendido');
    const { port } = new URL(this.origin);
    await stopServer(this.#server);
    await this.#startServer(port);
  }

  #query<Row>(sql: string): Row[] {
    const database = new DatabaseSync(join(this.#data, 'plataforma.db'), { readOnly: true });
    try {
      return database.prepare(sql).all() as Row[];
    } finally {
      database.close();
    }
  }

  storedEvents(): ClientEvent[] {
    return this.#query<{ body: string }>('SELECT body FROM events ORDER BY sequence').map(
      ({ body }) => {
        const event = parseClientEvent(JSON.parse(body));
        if (!event.ok) throw new Error('El servidor guardó un registro que no cumple el contrato');
        return event.value;
      },
    );
  }

  sessionCount(): number {
    return this.#query<{ total: number }>('SELECT COUNT(*) AS total FROM sessions')[0]?.total ?? 0;
  }

  async stop(): Promise<void> {
    await this.#desktop?.close();
    if (this.#server) await stopServer(this.#server);
    await rm(this.#data, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  }
}
