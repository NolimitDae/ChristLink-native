import { BadRequestException } from '@nestjs/common';

const names = new Intl.DisplayNames(['en'], { type: 'region', fallback: 'none' });
/** Names a map search or a listing understands better than the standard ones. */
const PLAIN: Record<string, string> = { HK: 'Hong Kong', MO: 'Macao', PS: 'Palestine', CD: 'Democratic Republic of the Congo', CG: 'Republic of the Congo', MM: 'Myanmar' };

/** "GB" → "United Kingdom"; null for anything that isn't a country code. */
export function countryName(code: unknown): string | null {
  if (typeof code !== 'string' || !/^[A-Z]{2}$/.test(code)) return null;
  // Retired codes (DD, ZR…) are rewritten to today's country, so they don't count
  if (Intl.getCanonicalLocales(`und-${code}`)[0] !== `und-${code}`) return null;
  return PLAIN[code] ?? names.of(code) ?? null;
}

/** A country sent by the app: its two-letter code, or null to clear it. */
export function parseCountry(v: unknown): string | null {
  if (v === null || v === '') return null;
  const code = typeof v === 'string' ? v.trim().toUpperCase() : '';
  if (!countryName(code)) throw new BadRequestException('Invalid country.');
  return code;
}

let byName: Map<string, string> | undefined;
/** A country as a listing or flyer writes it (code or English name) → its code; undefined when not recognised. */
export function toCountryCode(v: unknown): string | undefined {
  if (typeof v !== 'string') return undefined;
  const text = v.trim().toUpperCase();
  if (!byName) {
    byName = new Map([['USA', 'US'], ['UK', 'GB'], ['GBR', 'GB'], ['ENGLAND', 'GB'], ['SCOTLAND', 'GB'], ['WALES', 'GB'], ['NORTHERN IRELAND', 'GB'], ['UNITED STATES OF AMERICA', 'US']]);
    const letters = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'];
    for (const a of letters) for (const b of letters) {
      const name = countryName(a + b);
      if (name && !byName.has(name.toUpperCase())) byName.set(name.toUpperCase(), a + b);
    }
  }
  return byName.get(text) ?? (countryName(text) ? text : undefined);
}
