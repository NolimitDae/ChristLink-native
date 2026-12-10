import type { GivingLink } from './types';

/** Same limit as the server (backend churches/giving.ts). */
export const MAX_GIVING_LINKS = 3;

const KNOWN: [RegExp, string][] = [
  [/(^|\.)tithe\.ly$/, 'Tithe.ly'],
  [/(^|\.)pushpay\.com$/, 'Pushpay'],
  [/(^|\.)givelify\.com$/, 'Givelify'],
  [/(^|\.)planningcenteronline\.com$/, 'Planning Center Giving'],
  [/(^|\.)subsplash\.com$/, 'Subsplash Giving'],
  [/(^|\.)paypal\.(com|me)$/, 'PayPal'],
  [/(^|\.)cash\.app$/, 'Cash App'],
  [/(^|\.)venmo\.com$/, 'Venmo'],
  [/(^|\.)zelle(pay)?\.com$/, 'Zelle'],
];

/** "tithe.ly/give" → "https://tithe.ly/give"; empty stays empty. */
export function cleanGivingUrl(v: string): string {
  const s = v.trim();
  if (!s) return '';
  return /^https?:\/\//i.test(s) ? s.replace(/^http:\/\//i, 'https://') : `https://${s}`;
}

/** A name for a link when the owner leaves it blank: the giving service's name, else "Give online". */
export function givingLabel(url: string): string {
  try {
    const host = new URL(cleanGivingUrl(url)).hostname.toLowerCase();
    return KNOWN.find(([re]) => re.test(host))?.[1] ?? 'Give online';
  } catch {
    return 'Give online';
  }
}

/** Form rows → what the server stores: blank rows dropped, addresses made https, blank names filled in. */
export function toGivingLinks(rows: { label: string; url: string }[]): GivingLink[] {
  return rows
    .filter(r => r.url.trim())
    .slice(0, MAX_GIVING_LINKS)
    .map(r => {
      const url = cleanGivingUrl(r.url);
      return { label: r.label.trim() || givingLabel(url), url };
    });
}
