/** Browser: download the CSV (lib/shareFile.ts on phones). The app's TS config has no DOM types, hence the casts. */
interface Anchor {
  href: string;
  download: string;
  click(): void;
  remove(): void;
}
interface Doc {
  createElement(tag: 'a'): Anchor;
  body: { appendChild(el: Anchor): void };
}

export async function shareCsv(fileName: string, csv: string, _title: string): Promise<void> {
  const g = globalThis as unknown as {
    document?: Doc;
    Blob: new (parts: string[], opts: { type: string }) => object;
    URL: { createObjectURL(b: object): string; revokeObjectURL(u: string): void };
  };
  if (!g.document) throw new Error('Downloads aren’t available here.');
  const url = g.URL.createObjectURL(new g.Blob([`﻿${csv}`], { type: 'text/csv;charset=utf-8' }));
  const a = g.document.createElement('a');
  a.href = url;
  a.download = fileName;
  g.document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => g.URL.revokeObjectURL(url), 10_000);
}
