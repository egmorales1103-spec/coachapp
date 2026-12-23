import type { IncomingMessage } from 'node:http';
import { MAX_REQUEST_BYTES } from '../shared/platform/api';
import { ApiError } from './api-error';

const JSON_TYPE = /^application\/json\s*(?:;\s*charset\s*=\s*"?utf-8"?\s*)?$/i;

const tooLarge = () =>
  new ApiError(413, 'request-too-large', 'La solicitud es muy grande. Enviá menos datos.', {
    headers: { Connection: 'close' },
  });

export function assertJsonRequest(request: IncomingMessage): void {
  const encoding = request.headers['content-encoding'];
  if (
    !JSON_TYPE.test(request.headers['content-type'] ?? '') ||
    (encoding && encoding !== 'identity')
  ) {
    throw new ApiError(415, 'content-type-invalid', 'La solicitud debe enviarse como JSON.', {
      headers: { Connection: 'close' },
    });
  }
  if (Number(request.headers['content-length'] ?? 0) > MAX_REQUEST_BYTES) throw tooLarge();
}

function readBytes(request: IncomingMessage): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    const stop = () => {
      request.off('data', onData);
      request.off('end', onEnd);
      request.off('close', onInterrupted);
      request.off('error', onInterrupted);
    };
    const onData = (chunk: Buffer) => {
      size += chunk.length;
      if (size > MAX_REQUEST_BYTES) {
        stop();
        request.pause();
        reject(tooLarge());
        return;
      }
      chunks.push(chunk);
    };
    const onEnd = () => {
      stop();
      resolve(Buffer.concat(chunks));
    };
    const onInterrupted = () => {
      stop();
      reject(new ApiError(400, 'request-interrupted', 'La solicitud llegó incompleta.'));
    };
    request.on('data', onData);
    request.on('end', onEnd);
    request.on('close', onInterrupted);
    request.on('error', onInterrupted);
  });
}

export async function readJsonBody(request: IncomingMessage): Promise<unknown> {
  const bytes = await readBytes(request);
  try {
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  } catch (error) {
    if (error instanceof SyntaxError || error instanceof TypeError) {
      throw new ApiError(400, 'json-invalid', 'La solicitud no tiene un formato válido.');
    }
    throw error;
  }
}
