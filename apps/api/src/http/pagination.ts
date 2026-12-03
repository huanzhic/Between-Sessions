import { limits } from "@between-sessions/contracts";

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(value: unknown): value is string {
  return typeof value === "string" && uuidPattern.test(value);
}

// Keyset position: the sort instant and ID of the last item on a page.
export type PageCursor = { at: Date; id: string };

export type Page<T> = { items: T[]; next: PageCursor | null };

export function encodeCursor(cursor: PageCursor): string {
  return Buffer.from(JSON.stringify([cursor.at.toISOString(), cursor.id])).toString("base64url");
}

// Returns null for no cursor and undefined for a value this API did not issue.
export function readCursor(value: unknown): PageCursor | null | undefined {
  if (value === undefined) return null;
  if (typeof value !== "string") return undefined;
  try {
    const parsed: unknown = JSON.parse(Buffer.from(value, "base64url").toString("utf8"));
    if (Array.isArray(parsed) && parsed.length === 2 && typeof parsed[0] === "string" && isUuid(parsed[1])) {
      const at = new Date(parsed[0]);
      if (!Number.isNaN(at.getTime())) return { at, id: parsed[1] };
    }
  } catch {
    // Falls through to the invalid-cursor result.
  }
  return undefined;
}

// Repositories fetch one extra row to learn whether another page exists.
export const fetchSize = limits.pageSize + 1;

export function toPage<Row extends { id: string }, T>(
  rows: Row[],
  sortKey: (row: Row) => Date,
  view: (row: Row) => T,
): Page<T> {
  const items = rows.slice(0, limits.pageSize);
  const last = items.at(-1);
  return {
    items: items.map(view),
    next: rows.length > limits.pageSize && last ? { at: sortKey(last), id: last.id } : null,
  };
}

export function pageBody<T>(page: Page<T>) {
  return { items: page.items, nextCursor: page.next ? encodeCursor(page.next) : null };
}
