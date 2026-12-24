let mockFocused = true;
jest.mock('expo-router', () => {
  const { useEffect } = require('react');
  return { useFocusEffect: (cb: () => void) => { const on = mockFocused; useEffect(() => (on ? cb() : undefined), [cb, on]); } };
});
import React from 'react';
import { AppState } from 'react-native';
import { act, render } from '@testing-library/react-native';
import { useLive } from '../../hooks/useLive';

let onState: (s: string) => void;
const setState = (s: string) => {
  (AppState as { currentState: string }).currentState = s;
  onState(s);
};
const Probe = ({ fn, enabled }: { fn: () => Promise<unknown>; enabled?: boolean }) => {
  useLive(fn, 15_000, enabled);
  return null;
};
const pass = (ms: number) => act(async () => { await jest.advanceTimersByTimeAsync(ms); });

beforeEach(() => {
  jest.useFakeTimers();
  mockFocused = true;
  (AppState as { currentState: string }).currentState = 'active';
  jest.spyOn(AppState, 'addEventListener').mockImplementation(((_: string, cb: (s: string) => void) => {
    onState = cb;
    return { remove: () => undefined };
  }) as never);
});
afterEach(() => jest.useRealTimers());

it('refreshes on a timer, not on open (the screen loads itself)', async () => {
  const fn = jest.fn(async () => undefined);
  render(<Probe fn={fn} />);
  await pass(14_000);
  expect(fn).toHaveBeenCalledTimes(0);
  await pass(17_000);
  expect(fn).toHaveBeenCalledTimes(2);
});

it('stops in the background and catches up on return', async () => {
  const fn = jest.fn(async () => undefined);
  render(<Probe fn={fn} />);
  act(() => setState('background'));
  await pass(60_000);
  expect(fn).toHaveBeenCalledTimes(0);
  await act(async () => setState('active'));
  expect(fn).toHaveBeenCalledTimes(1);
});

it('stops when another screen is on top and catches up on return', async () => {
  const fn = jest.fn(async () => undefined);
  const ui = render(<Probe fn={fn} />);
  mockFocused = false;
  ui.rerender(<Probe fn={fn} />);
  await pass(60_000);
  expect(fn).toHaveBeenCalledTimes(0);
  mockFocused = true;
  ui.rerender(<Probe fn={fn} />);
  await pass(0);
  expect(fn).toHaveBeenCalledTimes(1);
});

it('never overlaps a slow refresh, and survives a failed one', async () => {
  let finish: () => void = () => undefined;
  const fn = jest.fn().mockImplementationOnce(() => new Promise<void>((_, no) => { finish = () => no(new Error('offline')); }));
  render(<Probe fn={fn} />);
  await pass(46_000);
  expect(fn).toHaveBeenCalledTimes(1);
  await act(async () => finish());
  await pass(15_000);
  expect(fn).toHaveBeenCalledTimes(2);
});

it('does nothing while disabled', async () => {
  const fn = jest.fn(async () => undefined);
  render(<Probe fn={fn} enabled={false} />);
  await pass(60_000);
  expect(fn).not.toHaveBeenCalled();
});
