export const DATABASE_KEY_BYTES = 32;

declare const databaseKeyBrand: unique symbol;

export type DatabaseKey = Uint8Array & { readonly [databaseKeyBrand]: true };

export class InvalidDatabaseKeyError extends Error {
  readonly kind = 'invalid-key';

  constructor() {
    super(`La clave de la base de datos debe ser de ${DATABASE_KEY_BYTES} bytes.`);
    this.name = 'InvalidDatabaseKeyError';
  }
}

export class WrongKeyOrCorruptError extends Error {
  readonly kind = 'wrong-key-or-corrupt';

  constructor(options?: ErrorOptions) {
    super(
      'No se pudo abrir el archivo de datos: la clave no corresponde o el archivo está dañado. El archivo no se modificó.',
      options,
    );
    this.name = 'WrongKeyOrCorruptError';
  }
}

export function parseDatabaseKey(value: unknown): DatabaseKey {
  if (!(value instanceof Uint8Array) || value.byteLength !== DATABASE_KEY_BYTES) {
    throw new InvalidDatabaseKeyError();
  }
  return value as DatabaseKey;
}

export function toRawKeyPragma(key: DatabaseKey): string {
  return `key = "x'${Buffer.from(key).toString('hex')}'"`;
}
