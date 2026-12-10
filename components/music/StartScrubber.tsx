import React, { useMemo, useRef, useState } from 'react';
import { PanResponder, StyleSheet, View, type LayoutChangeEvent } from 'react-native';
import { useTheme } from '../../contexts/ThemeContext';
import { haptic } from '../../lib/haptics';
import { MAX_START_MS, PREVIEW_MS, SNIPPET_MS, clampStart, formatClock } from '../../lib/music';
import { AppText } from '../ui';

const THUMB = 28;
const STEP_MS = 1000;

/**
 * Chooses where the snippet starts inside the 30 s preview. The gold band is the part that plays (SNIPPET_MS); the
 * thumb tracks the finger 1:1 and `onCommit` fires on release (play from there). Screen readers adjust it in 1 s steps.
 */
export function StartScrubber({
  value,
  onChange,
  onCommit,
  positionMs,
}: {
  value: number;
  onChange: (ms: number) => void;
  onCommit: (ms: number) => void;
  /** Where the preview is playing now, shown as a thin marker; null when stopped. */
  positionMs: number | null;
}) {
  const t = useTheme();
  const [width, setWidth] = useState(0);
  const grabFrom = useRef(0);
  const latest = useRef(value);
  latest.current = value;
  const cb = useRef({ onChange, onCommit });
  cb.current = { onChange, onCommit };
  const widthRef = useRef(0);
  widthRef.current = width;

  const toMs = (x: number) => clampStart((x / Math.max(1, widthRef.current)) * PREVIEW_MS);
  const toX = (ms: number) => (ms / PREVIEW_MS) * width;

  const pan = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        // Keep the drag when it drifts vertically (the sheet would take it to close)
        onPanResponderTerminationRequest: () => false,
        onPanResponderGrant: e => {
          // Tap on the track jumps there; a drag then moves from that point
          const ms = toMs(e.nativeEvent.locationX);
          grabFrom.current = ms;
          cb.current.onChange(ms);
        },
        onPanResponderMove: (_e, g) => {
          const ms = clampStart(grabFrom.current + (g.dx / Math.max(1, widthRef.current)) * PREVIEW_MS);
          if (ms !== latest.current) {
            // One selection tick per whole second passed, not per half-second step
            if (Math.floor(ms / 1000) !== Math.floor(latest.current / 1000)) haptic.tap();
            cb.current.onChange(ms);
          }
        },
        onPanResponderRelease: () => cb.current.onCommit(latest.current),
      }),
    [],
  );

  const adjust = (delta: number) => {
    const ms = clampStart(value + delta);
    onChange(ms);
    onCommit(ms);
  };

  const end = Math.min(PREVIEW_MS, value + SNIPPET_MS);

  return (
    <View style={{ gap: t.space.xs }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
        <AppText variant="label">Starts at {formatClock(value)}</AppText>
        <AppText variant="caption" tone="muted">
          Plays to {formatClock(end)}
        </AppText>
      </View>
      <View
        onLayout={(e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width)}
        style={styles.hit}
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel="Snippet start"
        accessibilityValue={{ min: 0, max: MAX_START_MS / 1000, now: Math.round(value / 1000), text: `Starts at ${formatClock(value)}` }}
        accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
        onAccessibilityAction={e => adjust(e.nativeEvent.actionName === 'increment' ? STEP_MS : -STEP_MS)}
        {...pan.panHandlers}
      >
        <View pointerEvents="none" style={[styles.track, { backgroundColor: t.c.surface3, borderRadius: t.radius.pill }]}>
          {width > 0 ? (
            <View
              style={[
                styles.band,
                { left: toX(value), width: toX(end) - toX(value), backgroundColor: t.c.goldDim, borderColor: t.c.goldHairline, borderRadius: t.radius.pill },
              ]}
            />
          ) : null}
          {width > 0 && positionMs !== null ? (
            <View style={[styles.marker, { left: Math.min(width - 2, toX(positionMs)), backgroundColor: t.c.goldText }]} />
          ) : null}
        </View>
        {width > 0 ? (
          <View
            pointerEvents="none"
            style={[
              styles.thumb,
              { left: toX(value) - THUMB / 2, backgroundColor: t.c.gold, borderColor: t.c.surface },
            ]}
          />
        ) : null}
      </View>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
        <AppText variant="caption" tone="faint">
          0:00
        </AppText>
        <AppText variant="caption" tone="faint">
          {formatClock(PREVIEW_MS)}
        </AppText>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  hit: { height: 44, justifyContent: 'center' },
  track: { height: 8, overflow: 'visible' },
  band: { position: 'absolute', top: -2, bottom: -2, borderWidth: 1 },
  marker: { position: 'absolute', top: -4, bottom: -4, width: 2 },
  thumb: { position: 'absolute', width: THUMB, height: THUMB, borderRadius: THUMB / 2, borderWidth: 3, top: (44 - THUMB) / 2 },
});
