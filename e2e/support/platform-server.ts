import { type ChildProcess, fork } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { join, resolve } from 'node:path';

const SERVER_ENTRY = resolve(
  import.meta.dirname,
  '..',
  '..',
  'dist-plataforma',
  'server',
  'index.js',
);
const CLOSE_MESSAGE = 'cerrar';
const ANY_FREE_PORT = '0';
const START_TIMEOUT_MS = 20_000;

export class PlatformServerProcess {
  readonly enrollmentKey = randomBytes(32).toString('base64url');
  #process: ChildProcess | null = null;
  #url: string | null = null;

  constructor(private readonly folder: string) {}

  get url(): string {
    if (this.#url === null) throw new Error('El servidor todavía no arrancó');
    return this.#url;
  }

  async start(): Promise<void> {
    const child = fork(SERVER_ENTRY, {
      stdio: ['ignore', 'ignore', 'inherit', 'ipc'],
      env: {
        ...process.env,
        COACHDESK_ACCESO_CLIENTES: '1',
        COACHDESK_ENTORNO: 'desarrollo',
        COACHDESK_CLAVE_INSCRIPCION: this.enrollmentKey,
        COACHDESK_SERVIDOR_BASE: join(this.folder, 'plataforma.db'),
        COACHDESK_SERVIDOR_HOST: '127.0.0.1',
        COACHDESK_SERVIDOR_PUERTO: this.#url === null ? ANY_FREE_PORT : new URL(this.#url).port,
      },
    });
    this.#process = child;
    const [message] = await Promise.race([
      once(child, 'message', { signal: AbortSignal.timeout(START_TIMEOUT_MS) }),
      once(child, 'exit').then(() => {
        throw new Error('El servidor se cerró antes de estar listo');
      }),
    ]);
    const { urls } = message as { urls: string[] };
    this.#url = urls[0] ?? null;
  }

  async cutPower(): Promise<void> {
    const child = this.#process;
    this.#process = null;
    if (child === null || child.exitCode !== null) return;
    const exited = once(child, 'exit');
    child.kill('SIGKILL');
    await exited;
  }

  async stop(): Promise<void> {
    const child = this.#process;
    this.#process = null;
    if (child === null || child.exitCode !== null) return;
    const exited = once(child, 'exit');
    child.send(CLOSE_MESSAGE);
    await exited;
  }
}
