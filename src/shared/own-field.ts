export const readOwnField = (input: unknown, field: string): unknown =>
  typeof input === 'object' && input !== null && Object.hasOwn(input, field)
    ? Reflect.get(input, field)
    : undefined;
