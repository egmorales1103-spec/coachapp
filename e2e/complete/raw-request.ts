import { connect } from 'node:net';

const TIMEOUT_MS = 10_000;

export interface RawReply {
  status: number;
  text: string;
}

export function requestRaw(serverUrl: string, path: string, cookie: string): Promise<RawReply> {
  const { hostname, port, host } = new URL(serverUrl);
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    const socket = connect({ host: hostname, port: Number(port) }, () => {
      socket.write(
        `GET ${path} HTTP/1.1\r\nHost: ${host}\r\nCookie: ${cookie}\r\nConnection: close\r\n\r\n`,
      );
    });
    socket.setTimeout(TIMEOUT_MS, () => socket.destroy(new Error(`Sin respuesta a ${path}`)));
    socket.on('data', (chunk) => chunks.push(chunk));
    socket.on('error', reject);
    socket.on('end', () => {
      const text = Buffer.concat(chunks).toString('utf8');
      const status = /^HTTP\/1\.1 (\d{3}) /.exec(text)?.[1];
      if (status === undefined) reject(new Error(`Respuesta ilegible a ${path}`));
      else resolve({ status: Number(status), text });
    });
  });
}
