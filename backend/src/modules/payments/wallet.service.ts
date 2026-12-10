import { ForbiddenException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { createHash, createHmac, timingSafeEqual } from 'crypto';
import * as forge from 'node-forge';
import JSZip = require('jszip');
import { PrismaService } from '../../prisma/prisma.service';
import appConfig from '../../config/app.config';
import { isUuid, JsonError } from './json-error';
import { piShortCode } from './tickets.service';
import { parseServiceAccount, saveUrl, upsertPass } from './google-wallet';

const LINK_TTL_SECONDS = 600;
const TRANSPARENT_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);

/** HMAC over ticket id + expiry (prefixed so it can never double as another token signed with JWT_SECRET). */
export function walletSignature(ticketId: string, exp: number, secret = appConfig().auth.jwt_secret ?? '') {
  return createHmac('sha256', secret).update(`wallet-pass:${ticketId}:${exp}`).digest('base64url');
}

export function walletSignatureValid(ticketId: string, exp: unknown, sig: unknown, now = Date.now(), secret?: string) {
  const expNum = Number(exp);
  if (!Number.isInteger(expNum) || expNum * 1000 < now || typeof sig !== 'string') return false;
  const expected = Buffer.from(walletSignature(ticketId, expNum, secret));
  const given = Buffer.from(sig);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

function signManifest(manifestJson: string, p12Base64: string, p12Password: string): Buffer {
  const p12Der = Buffer.from(p12Base64, 'base64');
  const p12Asn1 = forge.asn1.fromDer(p12Der.toString('binary'));
  const p12 = forge.pkcs12.pkcs12FromAsn1(p12Asn1, p12Password);
  let certPem: string | null = null;
  let keyPem: string | null = null;
  for (const safeContent of p12.safeContents) {
    for (const bag of safeContent.safeBags) {
      if (bag.type === forge.pki.oids.certBag && bag.cert) certPem = forge.pki.certificateToPem(bag.cert);
      if ((bag.type === forge.pki.oids.pkcs8ShroudedKeyBag || bag.type === forge.pki.oids.keyBag) && bag.key) {
        keyPem = forge.pki.privateKeyToPem(bag.key);
      }
    }
  }
  if (!certPem || !keyPem) throw new Error('Could not extract cert/key from P12.');
  const p7 = forge.pkcs7.createSignedData();
  p7.content = forge.util.createBuffer(manifestJson, 'utf8');
  p7.addCertificate(certPem);
  p7.addSigner({
    key: keyPem,
    certificate: certPem,
    digestAlgorithm: forge.pki.oids.sha256,
    authenticatedAttributes: [
      { type: forge.pki.oids.contentType, value: forge.pki.oids.data },
      { type: forge.pki.oids.messageDigest },
      // forge accepts a Date here at runtime; its types say string
      { type: forge.pki.oids.signingTime, value: new Date() as unknown as string },
    ],
  });
  p7.sign({ detached: true });
  return Buffer.from(forge.asn1.toDer(p7.toAsn1()).getBytes(), 'binary');
}

export type PassKind = 'ticket' | 'rsvp';

/** What a wallet pass shows, from a ticket or an RSVP (free events). */
interface PassData {
  id: string;
  eventId: string;
  shortCode: string;
  /** QR text: the same payload the in-app pass shows, so the door scanner treats both alike. */
  qr: string;
  typeName: string;
  quantity: number;
  email: string;
  events: { name: string; start_date: Date | null; end_date: Date | null; venue_name: string | null; city: string | null; state: string | null } | null;
}

const EVENT_FIELDS = { name: true, start_date: true, end_date: true, venue_name: true, city: true, state: true } as const;
/** Signed-link subject: tickets keep their old form so links already issued stay valid. */
const linkKey = (kind: PassKind, id: string) => (kind === 'rsvp' ? `rsvp:${id}` : id);
const notFound = (kind: PassKind) => new NotFoundException(kind === 'rsvp' ? 'RSVP not found or cancelled.' : 'Ticket not found or not confirmed.');

/** WALLET_LINK_BASE, e.g. https://christlinksocial.com (https only, no trailing slash), or null. */
export function walletLinkBase(env: NodeJS.ProcessEnv = process.env): string | null {
  const v = (env.WALLET_LINK_BASE || '').trim().replace(/\/+$/, '');
  return /^https:\/\/[a-z0-9.-]+$/i.test(v) ? v : null;
}

/** Apple Wallet .pkpass, same pass.json, files and signature as server.js. */
@Injectable()
export class WalletService {
  private readonly logger = new Logger('Wallet');

  constructor(private readonly prisma: PrismaService) {}

  private async findPass(kind: PassKind, id: string, userId: string | null): Promise<PassData | null> {
    if (!isUuid(id)) return null;
    const owner = userId ? { user_id: userId } : {};
    if (kind === 'rsvp') {
      const r = await this.prisma.rsvps.findFirst({ where: { id, status: 'confirmed', ...owner }, include: { events: { select: EVENT_FIELDS } } });
      if (!r) return null;
      return {
        id: r.id,
        eventId: r.event_id,
        shortCode: r.code,
        qr: JSON.stringify({ rsvpId: r.id, code: r.code, eventId: r.event_id }),
        typeName: 'RSVP',
        quantity: 1,
        email: '',
        events: r.events,
      };
    }
    const t = await this.prisma.tickets.findFirst({
      where: { id, status: 'confirmed', ...owner },
      include: { events: { select: EVENT_FIELDS }, ticket_types: { select: { name: true } } },
    });
    if (!t) return null;
    const shortCode = piShortCode(t);
    return {
      id: t.id,
      eventId: t.event_id,
      shortCode,
      qr: JSON.stringify({ ticketId: t.id, code: shortCode, eventId: t.event_id }),
      typeName: t.ticket_types?.name || 'General Admission',
      quantity: t.quantity || 1,
      email: t.buyer_email || '',
      events: t.events,
    };
  }

  /** Signed 10-minute link for Safari / Wallet, which can't send an Authorization header. Owner only. */
  async link(ticketId: string, userId: string, baseUrl: string, kind: PassKind = 'ticket') {
    if (!(await this.findPass(kind, ticketId, userId))) throw notFound(kind);
    const exp = Math.floor(Date.now() / 1000) + LINK_TTL_SECONDS;
    const query = `exp=${exp}&sig=${walletSignature(linkKey(kind, ticketId), exp)}`;
    // On production the link is the website's hand-off page (christlinksocial.com/wallet/…, web/server.mjs), so people
    // never see the API's address; without WALLET_LINK_BASE (staging, tests) it's the API's own signed route.
    const site = walletLinkBase();
    if (site) return { url: `${site}/wallet/${kind}/${ticketId}?${query}` };
    const path = kind === 'rsvp' ? 'rsvps' : 'tickets';
    return { url: `${baseUrl}/api/${path}/${ticketId}/wallet.pkpass?${query}` };
  }

  /** "Add to Google Wallet": creates the event class + ticket object, then returns the save link. Owner only. */
  async googleLink(ticketId: string, userId: string, fetchFn: typeof fetch = fetch, kind: PassKind = 'ticket') {
    const issuerId = appConfig().google_wallet.issuer_id;
    const sa = parseServiceAccount(appConfig().google_wallet.key_json_base64);
    if (!issuerId || !sa) throw new JsonError(503, { error: 'Google Wallet not configured on this server.' });
    const ticket = await this.findPass(kind, ticketId, userId);
    if (!ticket) throw notFound(kind);
    const ev = ticket.events;
    // RSVP objects get their own id space so they never collide with a ticket's
    const objectKey = kind === 'rsvp' ? `rsvp-${ticket.id}` : ticket.id;
    const holder = await this.prisma.profiles.findUnique({ where: { id: userId }, select: { full_name: true } });
    const place = [ev?.city, ev?.state].filter(Boolean).join(', ');
    try {
      await upsertPass(
        sa,
        issuerId,
        {
          ticketId: objectKey,
          eventId: ticket.eventId,
          shortCode: ticket.shortCode,
          eventName: ev?.name || 'Christ Link Event',
          venue: ev?.venue_name || place || 'See event details',
          address: place || null,
          start: ev?.start_date ?? null,
          end: ev?.end_date ?? null,
          ticketType: ticket.typeName,
          quantity: ticket.quantity,
          holder: holder?.full_name || null,
          barcodeValue: ticket.qr,
        },
        fetchFn,
      );
    } catch (e) {
      this.logger.error(`Google Wallet error: ${(e as Error).message}`);
      throw new JsonError(502, { error: 'Google Wallet is unavailable right now. Please try again.' });
    }
    return { url: saveUrl(sa, issuerId, objectKey) };
  }

  checkLink(ticketId: string, exp: unknown, sig: unknown, kind: PassKind = 'ticket') {
    if (!walletSignatureValid(linkKey(kind, ticketId), exp, sig)) throw new ForbiddenException('This wallet link has expired. Please try again.');
  }

  /** userId null = already authorized by a signed link. */
  async build(ticketId: string, userId: string | null, kind: PassKind = 'ticket'): Promise<{ buffer: Buffer; shortCode: string }> {
    const ticket = await this.findPass(kind, ticketId, userId);
    if (!ticket) throw notFound(kind);

    const p12Base64 = appConfig().apple_wallet.p12_base64;
    // server.js read APPLE_PASS_P12_PASSWORD; .env.example / BACKEND.md say APPLE_PASS_PASSWORD. Accept both.
    const p12Password = process.env.APPLE_PASS_P12_PASSWORD || appConfig().apple_wallet.password;
    const passTypeId = appConfig().apple_wallet.pass_type_id || 'pass.com.christlink.tickets';
    const teamId = appConfig().apple_wallet.team_id || 'QKP52JF8KD';
    if (!p12Base64 || !p12Password) throw new JsonError(503, { error: 'Apple Wallet not configured on this server.' });

    try {
      const ev = ticket.events ?? ({} as NonNullable<typeof ticket.events>);
      const shortCode = ticket.shortCode;
      const isRsvp = kind === 'rsvp';
      const eventName = ev.name || 'Christ Link Event';
      const venueName = ev.venue_name || (ev.city ? `${ev.city}${ev.state ? ', ' + ev.state : ''}` : 'See event details');
      const startDate = ev.start_date ? new Date(ev.start_date) : new Date();
      const fmtDate = startDate.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
      const barcode = {
        message: ticket.qr,
        format: 'PKBarcodeFormatQR',
        messageEncoding: 'iso-8859-1',
        altText: shortCode,
      };
      const passJson = {
        formatVersion: 1,
        passTypeIdentifier: passTypeId,
        serialNumber: ticket.id,
        teamIdentifier: teamId,
        organizationName: 'Christ Link',
        description: eventName,
        logoText: 'Christ Link',
        foregroundColor: 'rgb(240, 235, 224)',
        backgroundColor: 'rgb(10, 10, 15)',
        labelColor: 'rgb(201, 168, 76)',
        relevantDate: startDate.toISOString(),
        barcode,
        barcodes: [barcode],
        eventTicket: {
          primaryFields: [{ key: 'event', label: 'EVENT', value: eventName }],
          secondaryFields: [
            { key: 'date', label: 'DATE', value: fmtDate },
            isRsvp ? { key: 'qty', label: 'ADMISSION', value: 'RSVP · Free' } : { key: 'qty', label: 'TICKETS', value: String(ticket.quantity) },
          ],
          auxiliaryFields: [
            { key: 'venue', label: 'LOCATION', value: venueName },
            { key: 'type', label: 'TYPE', value: ticket.typeName },
          ],
          backFields: [
            { key: 'ticketid', label: isRsvp ? 'RSVP ID' : 'Ticket ID', value: ticket.id },
            { key: 'code', label: 'Confirmation', value: shortCode },
            ...(isRsvp ? [] : [{ key: 'email', label: 'Registered To', value: ticket.email }]),
            {
              key: 'terms',
              label: 'Terms',
              value: `This ${isRsvp ? 'RSVP' : 'ticket'} is non-transferable. Present QR code at entry. Issued by Christ Link.`,
            },
          ],
        },
      };

      const files: Record<string, Buffer> = {
        'pass.json': Buffer.from(JSON.stringify(passJson)),
        'icon.png': TRANSPARENT_PNG,
        'icon@2x.png': TRANSPARENT_PNG,
        'logo.png': TRANSPARENT_PNG,
        'logo@2x.png': TRANSPARENT_PNG,
      };
      const zip = new JSZip();
      const manifest: Record<string, string> = {};
      for (const [name, buf] of Object.entries(files)) {
        zip.file(name, buf);
        manifest[name] = createHash('sha1').update(buf).digest('hex');
      }
      const manifestStr = JSON.stringify(manifest);
      zip.file('manifest.json', manifestStr);
      zip.file('signature', signManifest(manifestStr, p12Base64, p12Password));
      const buffer = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
      return { buffer, shortCode };
    } catch (e) {
      this.logger.error(`Wallet generation error: ${(e as Error).message}`);
      throw new JsonError(500, { error: 'Failed to generate pass. ' + (e as Error).message });
    }
  }
}
