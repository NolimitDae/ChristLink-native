const mockRestore = jest.fn();
let mockData: object;
jest.mock('../../lib/restoreReminders', () => ({ restoreReminders: (...a: unknown[]) => mockRestore(...a) }));
jest.mock('../../contexts/AuthContext', () => ({ useAuth: () => ({ session: { user: { id: 'me' } } }) }));
jest.mock('../../contexts/AppDataContext', () => ({ useAppData: () => mockData }));
jest.mock('../../lib/session', () => ({ getSession: () => ({ accessToken: 'fresh', user: { id: 'me' } }) }));
import React from 'react';
import { render } from '@testing-library/react-native';
import { RestoreReminders } from '../../components/event/RestoreReminders';

beforeEach(() => {
  jest.useFakeTimers();
  mockRestore.mockClear();
});
afterEach(() => jest.useRealTimers());

it('restores once settings are in, skipping the kinds that are off', () => {
  mockData = { settings: null, settingsStatus: 'loading' };
  const view = render(<RestoreReminders />);
  jest.runAllTimers();
  mockData = { settings: { notification_prefs: { reminders: false, serve: false } }, settingsStatus: 'ready' };
  view.rerender(<RestoreReminders />);
  jest.runAllTimers();
  expect(mockRestore).not.toHaveBeenCalled();
  mockData = { settings: { notification_prefs: { reminders: false } }, settingsStatus: 'ready' };
  view.rerender(<RestoreReminders />);
  jest.runAllTimers();
  view.rerender(<RestoreReminders />);
  jest.runAllTimers();
  expect(mockRestore.mock.calls).toEqual([['me', 'fresh', { events: false, serve: true }]]);
});
