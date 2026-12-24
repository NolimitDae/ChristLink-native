import { useCallback, useEffect, useRef } from 'react';
import { AppState } from 'react-native';
import { useFocusEffect } from 'expo-router';

/** How often an open screen refreshes itself. */
export const LIVE = { fast: 15_000, normal: 30_000, slow: 60_000 } as const;

/** Coming back within this long of the last refresh doesn't fetch again. */
const FRESH_MS = 5_000;

/**
 * Keeps an open screen up to date: runs `refresh` every `every` ms while the screen is in view and the app is in front,
 * and at once when someone returns to it. It never runs twice at the same time and stops in the background.
 *
 * `refresh` must be quiet: no spinner or skeleton, and on failure keep what's on screen (the next run tries again).
 * The screen still does its own first load.
 */
export function useLive(refresh: () => Promise<unknown>, every: number = LIVE.normal, enabled = true): void {
  const latest = useRef(refresh);
  useEffect(() => {
    latest.current = refresh;
  }, [refresh]);
  // The screen's own first load covers the moment it opens
  const lastRun = useRef(0);
  const running = useRef(false);

  useFocusEffect(
    useCallback(() => {
      if (!enabled) return undefined;
      const run = async () => {
        if (running.current || (AppState.currentState && AppState.currentState !== 'active')) return;
        running.current = true;
        try {
          await latest.current();
        } catch {
          // Quiet by design: the next run tries again
        } finally {
          lastRun.current = Date.now();
          running.current = false;
        }
      };
      const back = () => {
        if (Date.now() - lastRun.current > FRESH_MS) run();
      };
      if (lastRun.current === 0) lastRun.current = Date.now();
      else back();
      const timer = setInterval(run, every);
      const sub = AppState.addEventListener('change', s => {
        if (s === 'active') back();
      });
      return () => {
        clearInterval(timer);
        sub.remove();
      };
    }, [every, enabled]),
  );
}
