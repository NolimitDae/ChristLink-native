import type { EventSales } from './types';

/**
 * Spreadsheet exports for hosts (Sales screen): CSV that Numbers, Excel and Google Sheets open as a sheet.
 * Built from the same data the screen shows; nothing extra leaves the server.
 */

/** One cell: quoted when needed; text that a spreadsheet would run as a formula gets a leading apostrophe. */
export function csvCell(v: string | number | null | undefined): string {
  if (v === null || v === undefined) return '';
  let s = String(v);
  if (typeof v === 'string' && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCsv(header: string[], rows: (string | number | null | undefined)[][]): string {
  return [header, ...rows].map(r => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
}

/** "2026-12-11 19:00" in the phone's time zone, which sorts correctly in a sheet. */
export function sheetTime(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

const dollars = (cents: number | null | undefined) => (cents === null || cents === undefined ? '' : (cents / 100).toFixed(2));

const STATUS: Record<string, string> = { confirmed: 'Paid', pending: 'Pending', cancelled: 'Cancelled', refunded: 'Refunded', failed: 'Failed' };

type SalesTicket = EventSales['tickets'][number] & { checked_in_at?: string | null };
type SalesRsvp = EventSales['rsvps'][number];

export function salesCsv(tickets: SalesTicket[]): string {
  return toCsv(
    ['Name', 'Email', 'Ticket type', 'Quantity', 'Status', 'Paid (USD)', 'Discount (USD)', 'Christ Link fee (USD)', 'You receive (USD)', 'Code', 'Purchased', 'Checked in'],
    tickets.map(t => [
      t.profiles?.full_name || '',
      t.buyer_email || t.profiles?.email || '',
      t.ticket_types?.name || t.ticket_type_name || 'General Admission',
      t.quantity || 1,
      STATUS[t.status] ?? t.status,
      dollars(t.total_charged_cents),
      t.discount_cents ? dollars(t.discount_cents) : '',
      dollars(t.platform_fee_cents),
      dollars(t.host_receives_cents),
      t.code || '',
      sheetTime(t.confirmed_at || t.created_at),
      sheetTime(t.checked_in_at ?? null),
    ]),
  );
}

export function rsvpCsv(rsvps: SalesRsvp[]): string {
  return toCsv(
    ['Name', 'Email', "RSVP'd", 'Code', 'Checked in'],
    rsvps.map(r => [r.profiles?.full_name || '', r.profiles?.email || '', sheetTime(r.created_at), r.code || '', sheetTime(r.checked_in_at ?? null)]),
  );
}

/** "night-of-worship-sales-2026-12-10.csv" */
export function sheetFileName(eventName: string, kind: 'sales' | 'rsvps', now = new Date()): string {
  const slug = eventName.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'event';
  return `${slug}-${kind}-${sheetTime(now.toISOString()).slice(0, 10)}.csv`;
}
