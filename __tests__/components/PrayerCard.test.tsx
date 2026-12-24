const mockPush = jest.fn();
jest.mock('@react-native-async-storage/async-storage', () => require('@react-native-async-storage/async-storage/jest/async-storage-mock'));
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush }) }));
import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { PrayerCard } from '../../components/community/PrayerCard';
import { ThemeProvider } from '../../contexts/ThemeContext';
import type { Prayer } from '../../lib/types';

const LONG = 'Heavenly Father, I come before You with a sincere heart. '.repeat(10).trim();
const prayer: Prayer = {
  id: 'p1', body: LONG, is_anonymous: false, created_at: '2026-12-24T00:00:00Z', answered_at: null, testimony: null, prayed_count: 0,
  has_prayed: false, is_mine: false, is_friend: false, church_id: null, author_id: 'u1', author_name: 'Grace', author_avatar_url: null, author_avatar_color: null,
};
const noop = () => undefined;
const show = (p: Partial<Prayer> = {}, linkAuthor?: boolean) =>
  render(
    <ThemeProvider>
      <PrayerCard prayer={{ ...prayer, ...p }} onPray={noop} onMarkAnswered={noop} onMenu={noop} linkAuthor={linkAuthor} />
    </ThemeProvider>,
  );
const layout = (height: number) => ({ nativeEvent: { layout: { x: 0, y: 0, width: 150, height } } });
const measure = (shown: number, full: number) => {
  const copies = screen.getAllByText(LONG, { includeHiddenElements: true });
  fireEvent(copies[0], 'layout', layout(shown));
  fireEvent(copies[1], 'layout', layout(full));
};

beforeEach(() => mockPush.mockClear());

describe('PrayerCard', () => {
  it('opens and closes a prayer that is cut off', () => {
    show();
    measure(240, 500);
    const text = () => screen.getAllByText(LONG, { includeHiddenElements: true })[0];
    expect(text().props.numberOfLines).toBe(12);
    fireEvent.press(screen.getByText('Read more'));
    expect(text().props.numberOfLines).toBeUndefined();
    fireEvent.press(screen.getByText('Show less'));
    expect(text().props.numberOfLines).toBe(12);
  });

  it('has no button when the whole prayer fits', () => {
    show();
    measure(240, 240);
    expect(screen.queryByText('Read more')).toBeNull();
  });

  it("opens the author's profile", () => {
    show();
    fireEvent.press(screen.getByLabelText("View Grace's profile"));
    expect(mockPush).toHaveBeenCalledWith('/user/u1');
  });

  it('never links an anonymous prayer, even your own', () => {
    show({ is_anonymous: true, is_mine: true });
    expect(screen.queryByLabelText(/profile/)).toBeNull();
  });

  it('does not link to the page you are already on', () => {
    show({}, false);
    expect(screen.queryByLabelText(/profile/)).toBeNull();
  });
});
