import { addressLabels, COUNTRIES, countryName, deviceCountry, foreignCountry, searchCountries } from '../../lib/countries';
import { draftFromEvent, draftToPayload, draftToUpdatePayload, emptyDraft } from '../../components/host/eventDraft';
import { applyPreview, emptyRepostDraft, repostPayload } from '../../lib/repost';
import { churchPlace } from '../../components/church/churchFormat';
import type { Event } from '../../lib/types';

const codes = (q: string) => searchCountries(q).map(c => c[0]);

it('lists each country once', () => {
  expect(new Set(COUNTRIES.map(c => c[0])).size).toBe(COUNTRIES.length);
  expect(new Set(COUNTRIES.map(c => c[1])).size).toBe(COUNTRIES.length);
});

it('finds countries by the start of a word, other names, codes and without accents', () => {
  expect(codes('niger')).toEqual(['NE', 'NG']);
  expect(codes('uk')).toEqual(['UA', 'GB']);
  expect(codes('England')).toEqual(['GB']);
  expect(codes('cote')).toEqual(['CI']);
  expect(codes('kingdom')).toEqual(['GB']);
  expect(codes('narnia')).toEqual([]);
});

it('guesses from the phone’s region', () => {
  expect(['en-NG', 'zh-Hant-HK', 'en-GB-u-hc-h12', 'en', 'es-419'].map(l => deviceCountry(l))).toEqual(['NG', 'HK', 'GB', 'US', 'US']);
});

it('names address parts the local way and leaves the US off addresses', () => {
  expect([addressLabels('GB'), addressLabels('CA'), addressLabels('FR'), addressLabels('')]).toEqual([
    { region: 'County', postal: 'Postcode' }, { region: 'Province', postal: 'Postal code' }, { region: 'Region', postal: 'Postal code' }, { region: 'State', postal: 'ZIP' },
  ]);
  expect([foreignCountry('US'), foreignCountry('GB'), foreignCountry(null), countryName('US')]).toEqual([null, 'United Kingdom', null, 'United States']);
  expect(churchPlace({ city: 'Ikeja', state: 'Lagos', country: 'NG' })).toBe('Ikeja, Lagos, Nigeria');
  expect(churchPlace({ city: 'Dover', state: 'DE', country: 'US' })).toBe('Dover, DE');
});

it('sends the country with in-person events, and leaves an older event’s unknown country alone', () => {
  const d = { ...emptyDraft(), city: 'Leeds', country: 'GB' };
  expect(draftToPayload(d).country).toBe('GB');
  expect(draftToUpdatePayload({ ...d, format: 'online' }).country).toBeNull();
  expect(draftFromEvent({ name: 'Old', city: 'Dover', format: 'in_person', is_paid: false } as Event).country).toBe('');
  const shared = applyPreview(emptyRepostDraft, { country: 'NG', city: 'Lagos', source_url: 'https://x.org' });
  expect(repostPayload({ ...shared, start: new Date() }).country).toBe('NG');
});
