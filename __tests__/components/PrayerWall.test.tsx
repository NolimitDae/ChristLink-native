const mockWall = jest.fn();
jest.mock('@react-native-async-storage/async-storage', () => require('@react-native-async-storage/async-storage/jest/async-storage-mock'));
jest.mock('expo-router', () => {
  const { useEffect } = require('react');
  return { useRouter: () => ({ push: jest.fn() }), useFocusEffect: (cb: () => void) => useEffect(cb, [cb]) };
});
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('../../contexts/AuthContext', () => {
  const session = { user: { id: 'me' } };
  return { useAuth: () => ({ session }) };
});
jest.mock('../../contexts/AppDataContext', () => {
  const value = { blockedIds: new Set(), settings: { home_church_id: 'c1' } };
  return { useAppData: () => value };
});
jest.mock('../../contexts/ToastContext', () => ({ useToast: () => ({ showToast: jest.fn() }) }));
jest.mock('../../contexts/GettingStartedContext', () => ({ useGettingStarted: () => ({ refresh: jest.fn() }) }));
jest.mock('../../lib/notifications', () => ({ scheduledReminderKeys: async () => new Set() }));
jest.mock('../../lib/features', () => ({ FeatureError: class extends Error {}, getPrayerWall: (...a: unknown[]) => mockWall(...a) }));
jest.mock('../../components/ReportSheet', () => ({ useReport: () => ({ open: jest.fn(), sheet: null }) }));
jest.mock('../../components/TabBar', () => ({ useTabBarClearance: () => 0 }));
jest.mock('../../lib/tabBarMotion', () => ({ onScrollTabBar: () => undefined }));
jest.mock('../../components/LoadError', () => ({ LoadError: () => null }));
jest.mock('../../components/community/ActionMenu', () => ({ ActionMenu: () => null }));
jest.mock('../../components/community/kindnessCheck', () => ({ confirmKindness: async () => true }));
import React from 'react';
import { AppState } from 'react-native';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { PrayerWall } from '../../components/community/PrayerWall';
import { ThemeProvider } from '../../contexts/ThemeContext';
import { peekMember, putMember } from '../../lib/memberCache';

const row = (id: string, body: string) => ({
  id, body, is_anonymous: true, created_at: '2026-12-24T00:00:00Z', answered_at: null, testimony: null, prayed_count: 0, has_prayed: false,
  is_mine: false, is_friend: false, church_id: null, author_id: null, author_name: null, author_avatar_url: null, author_avatar_color: null,
});
let answer: Record<string, (rows: unknown[]) => void>;
const wall = () => render(<ThemeProvider><PrayerWall bottomPad={0} /></ThemeProvider>);
const reply = (filter: string, rows: unknown[]) => act(async () => answer[filter](rows));
const tap = (label: string) => act(async () => { fireEvent.press(screen.getByText(label)); });
const wait = (ms: number) => act(async () => { jest.advanceTimersByTime(ms); });
const skeletons = () => screen.queryByLabelText('Loading prayers');

beforeEach(() => {
  jest.useFakeTimers();
  (AppState as { currentState: string }).currentState = 'active';
  answer = {};
  mockWall.mockReset().mockImplementation((f: string) => new Promise(r => { answer[f] = r; }));
  peekMember('someone-else', 'x'); // empties the session's lists
});
afterEach(() => jest.useRealTimers());

describe('PrayerWall filters', () => {
  it('keeps the list while a new filter loads quickly, with no skeleton flash', async () => {
    wall();
    expect(skeletons()).toBeTruthy(); // very first load
    await reply('all', [row('1', 'Healing for mom')]);
    await tap('Friends');
    expect(skeletons()).toBeNull();
    expect(screen.getByText('Healing for mom')).toBeTruthy();
    await wait(200);
    expect(skeletons()).toBeNull();
    await reply('friends', [row('2', 'New job')]);
    expect(screen.getByText('New job')).toBeTruthy();
    expect(screen.queryByText('Healing for mom')).toBeNull();
  });

  it('shows skeletons only when a first load is slow', async () => {
    wall();
    await reply('all', [row('1', 'Healing for mom')]);
    await tap('Friends');
    await wait(450);
    expect(skeletons()).toBeTruthy();
    await reply('friends', []);
    expect(skeletons()).toBeNull();
  });

  it('shows a filter seen before at once, even when the refresh is slow', async () => {
    wall();
    await reply('all', [row('1', 'Healing for mom')]);
    await tap('Friends');
    await reply('friends', [row('2', 'New job')]);
    await tap('All');
    await wait(2000);
    expect(skeletons()).toBeNull();
    expect(screen.getByText('Healing for mom')).toBeTruthy();
  });

  it('ignores a late answer for a filter you already left', async () => {
    wall();
    await reply('all', [row('1', 'Healing for mom')]);
    await tap('Friends');
    await tap('Mine');
    await reply('mine', [row('3', 'My prayer')]);
    await reply('friends', [row('2', 'New job')]);
    expect(screen.getByText('My prayer')).toBeTruthy();
    expect(screen.queryByText('New job')).toBeNull();
  });

  it('updates counts by itself and slips new prayers in at the top', async () => {
    wall();
    await reply('all', [row('1', 'Healing for mom')]);
    await wait(15_000);
    await reply('all', [row('9', 'Just posted'), { ...row('1', 'Healing for mom'), prayed_count: 7 }]);
    expect(skeletons()).toBeNull();
    expect(screen.getByText('Just posted')).toBeTruthy();
    expect(screen.getByLabelText('I prayed. 7 praying')).toBeTruthy();
  });

  it('holds new prayers behind a button while someone is reading further down', async () => {
    wall();
    await reply('all', [row('1', 'Healing for mom')]);
    fireEvent.scroll(screen.getByTestId('prayer-scroll'), {
      nativeEvent: { contentOffset: { x: 0, y: 500 }, contentSize: { width: 390, height: 3000 }, layoutMeasurement: { width: 390, height: 700 } },
    });
    await wait(15_000);
    await reply('all', [row('9', 'Just posted'), row('1', 'Healing for mom')]);
    expect(screen.queryByText('Just posted')).toBeNull();
    await tap('1 new prayer');
    expect(screen.getByText('Just posted')).toBeTruthy();
    expect(screen.queryByText('1 new prayer')).toBeNull();
  });

  it('comes back from the Feed without skeletons', async () => {
    const first = wall();
    await reply('all', [row('1', 'Healing for mom')]);
    first.unmount();
    wall();
    expect(skeletons()).toBeNull();
    expect(screen.getByText('Healing for mom')).toBeTruthy();
  });
});

it("never hands one member's lists to another", () => {
  putMember('a', 'feed', ['private']);
  expect(peekMember('a', 'feed')).toEqual(['private']);
  expect(peekMember('b', 'feed')).toBeNull();
  expect(peekMember('a', 'feed')).toBeNull();
});
