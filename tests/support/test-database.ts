import type { Migration } from '../../src/main/db/migrate';
import { MIGRATIONS } from '../../src/main/db/migrations';
import { type AppDatabase, openDatabase } from '../../src/main/db/open';

const IN_MEMORY = ':memory:';

export function openTestDatabase(migrations: readonly Migration[] = MIGRATIONS): AppDatabase {
  return openDatabase(IN_MEMORY, migrations);
}
