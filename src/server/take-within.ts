export interface WeightLimit {
  maxItems: number;
  maxBytes: number;
}

export interface Taken<T> {
  items: T[];
  hasMore: boolean;
}

export function takeWithin<T>(
  rows: Iterable<T>,
  weigh: (row: T) => number,
  { maxItems, maxBytes }: WeightLimit,
): Taken<T> {
  const items: T[] = [];
  let bytes = 0;
  for (const row of rows) {
    bytes += weigh(row);
    if (items.length > 0 && (items.length === maxItems || bytes > maxBytes)) {
      return { items, hasMore: true };
    }
    items.push(row);
  }
  return { items, hasMore: false };
}
