import { closeSync, openSync, readSync } from 'node:fs';

const PLAIN_SQLITE_HEADER = Buffer.from('SQLite format 3\0', 'latin1');

export function isPlainSqliteFile(path: string): boolean {
  const descriptor = openSync(path, 'r');
  try {
    const header = Buffer.alloc(PLAIN_SQLITE_HEADER.length);
    const bytesRead = readSync(descriptor, header, 0, header.length, 0);
    return bytesRead === header.length && header.equals(PLAIN_SQLITE_HEADER);
  } finally {
    closeSync(descriptor);
  }
}
