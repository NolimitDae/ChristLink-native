import { parseGivingLinks } from './giving';

describe('parseGivingLinks', () => {
  it('keeps clean https links', () => {
    expect(parseGivingLinks([{ label: ' Tithe.ly ', url: 'https://tithe.ly/give?c=1' }])).toEqual([{ label: 'Tithe.ly', url: 'https://tithe.ly/give?c=1' }]);
    expect(parseGivingLinks([])).toEqual([]);
  });

  it('refuses bad input', () => {
    expect(() => parseGivingLinks('x')).toThrow();
    expect(() => parseGivingLinks([{ label: 'Give', url: 'http://tithe.ly' }])).toThrow(/https/);
    expect(() => parseGivingLinks([{ label: 'Give', url: 'javascript:alert(1)' }])).toThrow();
    expect(() => parseGivingLinks([{ label: '', url: 'https://tithe.ly' }])).toThrow();
    expect(() => parseGivingLinks([{ label: 'Give', url: 'https://christlinksocial.com/c/x' }])).toThrow();
    const four = Array.from({ length: 4 }, () => ({ label: 'Give', url: 'https://tithe.ly' }));
    expect(() => parseGivingLinks(four)).toThrow(/up to 3/);
  });
});
