import { csvCell, rsvpCsv, salesCsv, sheetFileName, sheetTime } from '../../lib/exportSheet';
import type { EventSales } from '../../lib/types';

describe('spreadsheet export', () => {
  it('quotes cells and defuses formulas', () => {
    expect(csvCell('Ann')).toBe('Ann');
    expect(csvCell('Smith, Jr.')).toBe('"Smith, Jr."');
    expect(csvCell('say "hi"')).toBe('"say ""hi"""');
    expect(csvCell('=HYPERLINK("x")')).toBe(`"'=HYPERLINK(""x"")"`);
    expect(csvCell('+1 555')).toBe("'+1 555");
    expect(csvCell(-5)).toBe('-5');
    expect(csvCell(null)).toBe('');
  });

  it('writes sales rows in dollars with status and check-in', () => {
    const tickets = [
      {
        id: 't1', event_id: 'e', user_id: 'u', quantity: 2, unit_price_cents: 1000, total_charged_cents: 2300,
        platform_fee_cents: 200, host_receives_cents: 2000, discount_cents: 0, status: 'confirmed', code: 'ABC12345',
        buyer_email: 'ann@example.com', created_at: '2026-12-01T15:00:00Z', ticket_types: { name: 'GA' },
        profiles: { id: 'u', full_name: 'Ann Lee' }, checked_in_at: null,
      },
    ] as unknown as EventSales['tickets'];
    const [header, row] = salesCsv(tickets).trim().split('\r\n');
    expect(header.split(',')[0]).toBe('Name');
    expect(row).toMatch(/^Ann Lee,ann@example\.com,GA,2,Paid,23\.00,,2\.00,20\.00,ABC12345,2026-12-01 \d\d:00,$/);
  });

  it('writes RSVP rows', () => {
    const rsvps = [
      { id: 'r', event_id: 'e', user_id: 'u', status: 'confirmed', created_at: '2026-12-02T10:00:00Z', code: 'K7Q2MX9P', checked_in_at: null, profiles: { id: 'u', full_name: 'Jo', email: 'jo@x.org' } },
    ] as unknown as EventSales['rsvps'];
    expect(rsvpCsv(rsvps).split('\r\n')[1]).toMatch(/^Jo,jo@x\.org,2026-12-0\d \d\d:00,K7Q2MX9P,$/);
  });

  it('names files and formats times', () => {
    expect(sheetFileName('Night of Worship!', 'sales', new Date(2026, 11, 10, 9))).toBe('night-of-worship-sales-2026-12-10.csv');
    expect(sheetFileName('🙏', 'rsvps', new Date(2026, 11, 10, 9))).toBe('event-rsvps-2026-12-10.csv');
    expect(sheetTime('nope')).toBe('');
  });
});
