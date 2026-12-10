import { componentPath } from '../../lib/errorPath';

describe('componentPath', () => {
  it('names the first components of a React stack', () => {
    const stack = '\n    in SongCard (at PostCard.tsx:12)\n    in View\n    in PostCard\n    in FlatList\n    in CommunityScreen\n    in RootLayout';
    expect(componentPath(stack)).toBe('SongCard ‹ PostCard ‹ FlatList ‹ CommunityScreen');
    expect(componentPath('\n    at ChurchPage (main.jsbundle:1:2)\n    at Screen')).toBe('ChurchPage ‹ Screen');
    expect(componentPath(null)).toBeNull();
  });
});
