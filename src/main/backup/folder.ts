import { readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { type CopyKind, copiesToRemove } from './rules';
import { KEY_FILE_SUFFIX } from './verified-copy';

export function listFileNames(folder: string): string[] {
  return readdirSync(folder, { withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => entry.name);
}

export function removeSurplusCopies(
  folder: string,
  kind: CopyKind,
  options: { keep: number; keepName: string; isDevelopment: boolean },
): void {
  const failures: unknown[] = [];
  for (const name of copiesToRemove(listFileNames(folder), kind, options)) {
    try {
      rmSync(join(folder, name), { force: true });
      rmSync(join(folder, `${name}${KEY_FILE_SUFFIX}`), { force: true });
    } catch (error) {
      failures.push(error);
    }
  }
  if (failures.length > 0) {
    throw new AggregateError(failures, 'No se pudieron quitar todas las copias que sobran.');
  }
}
