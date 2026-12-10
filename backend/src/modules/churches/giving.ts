import { BadRequestException } from '@nestjs/common';

export interface GivingLink {
  label: string;
  url: string;
}

export const MAX_GIVING_LINKS = 3;
const MAX_LABEL = 40;
const MAX_URL = 500;

/**
 * Giving links as stored: at most 3, each an https address on another site (never Christ Link itself) with a short
 * label. The app only opens them in the browser: the church collects the gift, never this app (App Store 3.2.2).
 */
export function parseGivingLinks(input: unknown): GivingLink[] {
  if (!Array.isArray(input)) throw new BadRequestException('Giving links must be a list.');
  if (input.length > MAX_GIVING_LINKS) throw new BadRequestException(`Add up to ${MAX_GIVING_LINKS} giving links.`);
  return input.map((raw) => {
    const r = (raw ?? {}) as { label?: unknown; url?: unknown };
    const label = typeof r.label === 'string' ? r.label.trim() : '';
    const url = typeof r.url === 'string' ? r.url.trim() : '';
    if (!label || label.length > MAX_LABEL) throw new BadRequestException(`Each giving link needs a name of up to ${MAX_LABEL} characters.`);
    let parsed: URL;
    try {
      parsed = new URL(url);
    } catch {
      throw new BadRequestException(`"${label}" isn't a valid web address.`);
    }
    if (parsed.protocol !== 'https:' || url.length > MAX_URL) throw new BadRequestException(`"${label}" must be a secure (https) address.`);
    const host = parsed.hostname.toLowerCase();
    if (host === 'christlinksocial.com' || host.endsWith('.christlinksocial.com')) {
      throw new BadRequestException('Use your church’s own giving page (Tithe.ly, Pushpay, your website…).');
    }
    return { label, url: parsed.toString() };
  });
}
