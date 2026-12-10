import { cleanGivingUrl, givingLabel, toGivingLinks } from '../../lib/giving';

describe('giving links', () => {
  it('makes addresses https', () => {
    expect(cleanGivingUrl(' tithe.ly/give ')).toBe('https://tithe.ly/give');
    expect(cleanGivingUrl('http://example.org')).toBe('https://example.org');
    expect(cleanGivingUrl('')).toBe('');
  });

  it('names known services', () => {
    expect(givingLabel('https://tithe.ly/give?c=1')).toBe('Tithe.ly');
    expect(givingLabel('pushpay.com/g/grace')).toBe('Pushpay');
    expect(givingLabel('https://www.paypal.com/donate')).toBe('PayPal');
    expect(givingLabel('https://gracechurch.org/give')).toBe('Give online');
    expect(givingLabel('not a url')).toBe('Give online');
  });

  it('cleans form rows', () => {
    expect(
      toGivingLinks([
        { label: '', url: 'tithe.ly/give' },
        { label: '  ', url: '  ' },
        { label: 'Building fund', url: 'https://gracechurch.org/build' },
      ]),
    ).toEqual([
      { label: 'Tithe.ly', url: 'https://tithe.ly/give' },
      { label: 'Building fund', url: 'https://gracechurch.org/build' },
    ]);
  });
});
