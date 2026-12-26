import { countryName, parseCountry, toCountryCode } from './country';

describe('country', () => {
  it('takes a two-letter code, null or empty', () => {
    expect(parseCountry('ng')).toBe('NG');
    expect(parseCountry('')).toBeNull();
    expect(parseCountry(null)).toBeNull();
    for (const bad of ['Nigeria', 'QX', 7, {}]) expect(() => parseCountry(bad)).toThrow('Invalid country.');
  });

  it('reads what listings write', () => {
    expect(['GB', 'UK', 'uk', 'England', 'United Kingdom'].map(toCountryCode)).toEqual(['GB', 'GB', 'GB', 'GB', 'GB']);
    expect(['USA', 'United States', 'Nigeria', 'Hong Kong', 'Germany', 'Vietnam', 'Zimbabwe'].map(toCountryCode)).toEqual(['US', 'US', 'NG', 'HK', 'DE', 'VN', 'ZW']);
    expect([undefined, '', 'Narnia', 5].map(toCountryCode)).toEqual([undefined, undefined, undefined, undefined]);
    expect(countryName('GB')).toBe('United Kingdom');
  });
});
