import { mergeFirstPage, splitArrivals } from '../../lib/liveList';

const r = (id: string, min: number, n = 0) => ({ id, created_at: new Date(Date.UTC(2026, 0, 1, 0, min)).toISOString(), n });

describe('live list merging', () => {
  it('updates counts, drops deleted rows and keeps older loaded pages', () => {
    const shown = [r('d', 4), r('c', 3), r('b', 2), r('a', 1)];
    const merged = mergeFirstPage(shown, [r('e', 5), r('d', 4, 9), r('b', 2)], 3); // c was deleted
    expect(merged.map(x => x.id)).toEqual(['e', 'd', 'b', 'a']);
    expect(merged[1].n).toBe(9);
  });

  it('a page that is not full is the whole list', () => {
    expect(mergeFirstPage([r('b', 2), r('a', 1)], [r('b', 2)], 3).map(x => x.id)).toEqual(['b']);
  });

  it('separates rows that just arrived', () => {
    const { known, arrived } = splitArrivals([r('a', 1)], [r('b', 2), r('a', 1)]);
    expect(known.map(x => x.id)).toEqual(['a']);
    expect(arrived.map(x => x.id)).toEqual(['b']);
  });
});
