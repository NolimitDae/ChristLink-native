import { draftToUpdatePayload, emptyDraft, validateDraft, type EventDraft } from '../../components/host/eventDraft';
import { isOwnSiteLink } from '../../lib/validation';

const NOW = new Date(2026, 10, 18, 12, 0).getTime();
const draft = (patch: Partial<EventDraft>): EventDraft => ({
  ...emptyDraft(),
  name: 'Bible Study',
  format: 'online',
  start: new Date(2026, 10, 24, 19, 0),
  end: new Date(2026, 10, 24, 20, 0),
  ...patch,
});

describe('online event links', () => {
  it('are optional (FaceTime and phone calls have no link)', () => {
    expect(validateDraft(draft({ online_url: '' }), { editing: false, now: NOW }).online_url).toBeUndefined();
    expect(validateDraft(draft({ online_url: 'https://zoom.us/j/123' }), { editing: false, now: NOW }).online_url).toBeUndefined();
  });

  it('cannot point back at a Christ Link page', () => {
    expect(validateDraft(draft({ online_url: 'https://christlinksocial.com/e/dw-bible-study-ffeabba5' }), { editing: false, now: NOW }).online_url).toMatch(/not a Christ Link page/);
    expect(isOwnSiteLink('https://www.christlinksocial.com/event/x')).toBe(true);
    expect(isOwnSiteLink('https://meet.google.com/abc')).toBe(false);
    expect(isOwnSiteLink('not a url')).toBe(false);
  });
});

describe('editing an event', () => {
  it('sends null for emptied fields so the server clears them', () => {
    const p = draftToUpdatePayload(draft({ online_url: '', venue_name: 'TBD', city: 'TBD' }));
    expect(p).toMatchObject({ online_url: null, venue_name: null, city: null, description: null });
    expect(draftToUpdatePayload(draft({ online_url: 'https://zoom.us/j/1' })).online_url).toBe('https://zoom.us/j/1');
  });
});
