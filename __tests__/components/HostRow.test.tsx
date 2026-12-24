const mockPush = jest.fn();
jest.mock('@react-native-async-storage/async-storage', () => require('@react-native-async-storage/async-storage/jest/async-storage-mock'));
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush }) }));
import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { HostRow } from '../../components/event/HostRow';
import { ThemeProvider } from '../../contexts/ThemeContext';
import type { Event } from '../../lib/types';

const base = { id: 'e1', host_id: 'u1', host_name: 'David' } as Event;
const church = { id: 'c1', name: 'Abundant Life', logo_url: null, verified: true };
const show = (e: Partial<Event>) => render(<ThemeProvider><HostRow event={{ ...base, ...e }} /></ThemeProvider>);

it('names the church and opens its page when the event is on it', () => {
  show({ host_church: church });
  expect(screen.queryByText(/David/)).toBeNull();
  fireEvent.press(screen.getByLabelText('Hosted by Abundant Life, verified church. View church page'));
  expect(mockPush).toHaveBeenLastCalledWith('/church/c1');
});

it('names the member otherwise, and whoever shared a repost', () => {
  show({ host_church: null });
  fireEvent.press(screen.getByLabelText('Hosted by David. View profile'));
  expect(mockPush).toHaveBeenLastCalledWith('/user/u1');
  show({ is_repost: true, host_church: church });
  expect(screen.getByLabelText('Shared by David. View profile')).toBeTruthy();
});
