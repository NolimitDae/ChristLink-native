interface Row {
  id: string;
  created_at: string;
}

/**
 * A refreshed first page over a longer newest-first list: the page replaces the stretch it covers (so edits, counts and
 * deletions show) and older rows already loaded by scrolling stay.
 */
export function mergeFirstPage<T extends Row>(shown: T[], page: T[], pageSize: number): T[] {
  if (page.length < pageSize) return page;
  const oldest = Date.parse(page[page.length - 1].created_at);
  const ids = new Set(page.map(r => r.id));
  return [...page, ...shown.filter(r => !ids.has(r.id) && Date.parse(r.created_at) < oldest)];
}

/** Splits a merged list into rows already on screen and rows that just arrived. */
export function splitArrivals<T extends Row>(shown: T[], merged: T[]): { known: T[]; arrived: T[] } {
  const ids = new Set(shown.map(r => r.id));
  return { known: merged.filter(r => ids.has(r.id)), arrived: merged.filter(r => !ids.has(r.id)) };
}
