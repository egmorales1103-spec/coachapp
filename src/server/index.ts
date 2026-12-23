import { networkInterfaces } from 'node:os';
import { fileURLToPath } from 'node:url';
import { PORT_VARIABLE, readServerConfig, type ServerConfig } from './config';
import { createPlatformServer, type ServerLogger } from './server';

const CLOSE_MESSAGE = 'cerrar';
const CLIENT_FOLDER = fileURLToPath(new URL('../client', import.meta.url));

const errorCode = (error: unknown): string =>
  error instanceof Error && 'code' in error && typeof error.code === 'string'
    ? error.code
    : 'sin-codigo';

function describeFailure(error: unknown): string {
  if (!(error instanceof Error)) return 'desconocido';
  const frames = (error.stack ?? '')
    .split('\n')
    .filter((line) => line.startsWith('    at '))
    .slice(0, 4)
    .map((line) => line.trim());
  return [error.name, errorCode(error), ...frames].join(' | ');
}

const consoleLogger: ServerLogger = {
  request: ({ method, route, status, durationMs }) => {
    console.log(`${new Date().toISOString()} ${method} ${route} ${status} ${durationMs}ms`);
  },
  failure: (route, error) => {
    console.error(`${new Date().toISOString()} error en ${route}: ${describeFailure(error)}`);
  },
};

function reachableUrls(host: string, port: number): string[] {
  if (host !== '0.0.0.0' && host !== '::') {
    return [`http://${host.includes(':') ? `[${host}]` : host}:${port}`];
  }
  const addresses = Object.values(networkInterfaces())
    .flatMap((entries) => entries ?? [])
    .filter(({ family, internal }) => family === 'IPv4' && !internal)
    .map(({ address }) => `http://${address}:${port}`);
  return [`http://127.0.0.1:${port}`, ...addresses];
}

async function start({ host, port, ...options }: ServerConfig): Promise<void> {
  const server = createPlatformServer({
    ...options,
    clientFolder: CLIENT_FOLDER,
    logger: consoleLogger,
  });
  let isClosing = false;
  const stop = () => {
    if (isClosing) return;
    isClosing = true;
    server.close().then(
      () => process.exit(0),
      (error: unknown) => {
        consoleLogger.failure('cierre', error);
        process.exit(1);
      },
    );
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
  process.on('SIGHUP', stop);
  process.on('disconnect', stop);
  process.on('message', (message) => {
    if (message === CLOSE_MESSAGE) stop();
  });

  try {
    const address = await server.listen(port, host);
    const urls = reachableUrls(host, address.port);
    console.log(`Servidor listo en ${urls.join(' y ')}`);
    process.send?.({ urls });
  } catch (error) {
    await server.close();
    throw error;
  }
}

const explainStartFailure = (error: unknown): string =>
  errorCode(error) === 'EADDRINUSE'
    ? `Ese puerto ya está ocupado. Cerrá el otro programa o definí ${PORT_VARIABLE} con otro número.`
    : `No se pudo iniciar el servidor: ${describeFailure(error)}`;

const config = readServerConfig(process.env);
if (config.ok) {
  start(config.value).catch((error: unknown) => {
    console.error(explainStartFailure(error));
    process.exit(1);
  });
} else {
  console.error(config.errors.map(({ message }) => message).join('\n'));
  process.exitCode = 1;
}
