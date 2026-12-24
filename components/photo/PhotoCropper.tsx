import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Image, Modal, PanResponder, Platform, StyleSheet, View, type GestureResponderEvent, type ViewInstance, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import Svg, { Path, Rect } from 'react-native-svg';
import { useTheme } from '../../contexts/ThemeContext';
import {
  clampView, coverScale, cropToView, fitZoom, frameFor, isWholePhoto, MAX_ZOOM, panLimit, viewToCrop, zoomAround,
  type CropRect, type CropView, type FrameSpec, type Size,
} from '../../lib/crop';
import { haptic } from '../../lib/haptics';
import { rubberband, SPRING } from '../../lib/motion';
import { AppText, Button, Chip, IconButton } from '../ui';

/** The photo is laid out this much larger and scaled down, so it stays sharp when zoomed in. */
const SHARP = 2;
const MARGIN = 20;
const ZOOM_STEP = 1.35;
/** Browsers otherwise take the pinch and zoom the whole page. */
const NO_PAGE_ZOOM = Platform.OS === 'web' ? ({ touchAction: 'none', userSelect: 'none' } as ViewStyle) : null;

export interface CropRequest {
  uri: string;
  photo: Size;
  spec: FrameSpec;
  crop?: CropRect;
}

/** Full-screen framing: drag to move, pinch or use the buttons to zoom. `onDone(undefined)` = use the whole photo. */
export function PhotoCropper({ request, onCancel, onDone }: {
  request: CropRequest | null;
  onCancel: () => void;
  onDone: (crop: CropRect | undefined) => void;
}) {
  return (
    <Modal visible={!!request} animationType="fade" onRequestClose={onCancel} statusBarTranslucent>
      <StatusBar style="light" />
      {request ? <Editor {...request} onCancel={onCancel} onDone={onDone} /> : null}
    </Modal>
  );
}

function Editor({ uri, photo, spec, crop, onCancel, onDone }: CropRequest & { onCancel: () => void; onDone: (crop: CropRect | undefined) => void }) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const own = photo.width / photo.height;
  const [ratioIndex, setRatioIndex] = useState(() => {
    if (!crop) return 0;
    const was = (crop.width * photo.width) / (crop.height * photo.height);
    return Math.max(0, spec.ratios.findIndex(r => Math.abs((r.value ?? own) - was) < 0.01));
  });
  const [stage, setStage] = useState<Size | null>(null);
  const [touching, setTouching] = useState(false);
  const [zoomState, setZoomState] = useState(1);
  const stageRef = useRef<ViewInstance>(null);
  const centre = useRef({ x: 0, y: 0 });

  const ratio = spec.ratios[ratioIndex].value ?? own;
  const frame = useMemo(
    () => (stage ? frameFor(ratio, { width: stage.width - MARGIN * 2, height: stage.height - MARGIN * 2 }) : null),
    [stage, ratio],
  );
  const base = frame ? coverScale(photo, frame) : 1;
  const minZoom = frame && spec.fit ? fitZoom(photo, frame) : 1;

  // JS-driven on purpose: gestures read the position back at any moment
  const zoom = useRef(new Animated.Value(1)).current;
  const x = useRef(new Animated.Value(0)).current;
  const y = useRef(new Animated.Value(0)).current;
  const view = useRef<CropView>({ zoom: 1, x: 0, y: 0 });

  const show = (v: CropView) => {
    view.current = v;
    zoom.setValue(v.zoom);
    x.setValue(v.x);
    y.setValue(v.y);
  };
  const settle = (to: CropView) => {
    view.current = to;
    setZoomState(to.zoom);
    if (t.reduceMotion) {
      show(to);
      return;
    }
    Animated.parallel([
      Animated.spring(zoom, { toValue: to.zoom, ...SPRING.move, useNativeDriver: false }),
      Animated.spring(x, { toValue: to.x, ...SPRING.move, useNativeDriver: false }),
      Animated.spring(y, { toValue: to.y, ...SPRING.move, useNativeDriver: false }),
    ]).start();
  };

  // Opens on the earlier framing when re-adjusting; a new shape starts centred
  const restore = useRef(crop);
  useEffect(() => {
    if (!frame) return;
    const v = restore.current ? cropToView(photo, frame, restore.current) : { zoom: 1, x: 0, y: 0 };
    restore.current = undefined;
    view.current = v;
    setZoomState(v.zoom);
    zoom.setValue(v.zoom);
    x.setValue(v.x);
    y.setValue(v.y);
  }, [frame, photo, zoom, x, y]);

  /** Where the fingers are (from the frame's centre) and how far apart; null spread = one finger. */
  const fingers = (e: GestureResponderEvent) => {
    const ts = e.nativeEvent.touches?.length ? e.nativeEvent.touches : [e.nativeEvent];
    const [a, b] = [ts[0], ts[1]];
    const at = b ? { x: (a.pageX + b.pageX) / 2, y: (a.pageY + b.pageY) / 2 } : { x: a.pageX, y: a.pageY };
    return {
      at: { x: at.x - centre.current.x, y: at.y - centre.current.y },
      spread: b ? Math.max(1, Math.hypot(a.pageX - b.pageX, a.pageY - b.pageY)) : null,
    };
  };
  const start = useRef<{ view: CropView; at: { x: number; y: number }; spread: number | null } | null>(null);

  const move = (e: GestureResponderEvent) => {
    if (!frame) return;
    const f = fingers(e);
    // A finger went down or up: carry on from here, so nothing jumps
    if (!start.current || (start.current.spread === null) !== (f.spread === null)) {
      start.current = { view: view.current, ...f };
      return;
    }
    const from = start.current;
    let z = from.view.zoom;
    if (f.spread !== null && from.spread !== null) {
      z = (from.view.zoom * f.spread) / from.spread;
      if (z > MAX_ZOOM) z = MAX_ZOOM + rubberband(z - MAX_ZOOM, 2);
      if (z < minZoom) z = Math.max(minZoom * 0.6, minZoom + rubberband(z - minZoom, minZoom * 0.5));
    }
    const next = zoomAround(from.view, z, from.at, f.at);
    const max = panLimit(photo, frame, z);
    const soft = (v: number, m: number, size: number) => (Math.abs(v) <= m ? v : Math.sign(v) * (m + rubberband(Math.abs(v) - m, size)));
    // `view` keeps what's on screen; the start point keeps the finger's true position
    show({ zoom: z, x: soft(next.x, max.x, frame.width), y: soft(next.y, max.y, frame.height) });
  };
  const release = () => {
    start.current = null;
    setTouching(false);
    if (frame) settle(clampView(photo, frame, view.current, minZoom));
  };

  const handlers = useRef({ move, release, fingers });
  handlers.current = { move, release, fingers };
  const pan = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: e => {
        // Grab it wherever it is, even mid-spring
        const v = { ...view.current };
        zoom.stopAnimation(n => (v.zoom = n));
        x.stopAnimation(n => (v.x = n));
        y.stopAnimation(n => (v.y = n));
        view.current = v;
        start.current = { view: v, ...handlers.current.fingers(e) };
        setTouching(true);
      },
      onPanResponderMove: e => handlers.current.move(e),
      onPanResponderRelease: () => handlers.current.release(),
      onPanResponderTerminate: () => handlers.current.release(),
    }),
  ).current;

  const zoomBy = (k: number) => {
    if (frame) settle(clampView(photo, frame, zoomAround(view.current, view.current.zoom * k, { x: 0, y: 0 }), minZoom));
  };
  const canFit = !!spec.fit && minZoom < 0.99;
  const fitted = canFit && zoomState < 1;

  const done = () => {
    if (!frame) return;
    haptic.success();
    const c = viewToCrop(photo, frame, clampView(photo, frame, view.current, minZoom));
    onDone(isWholePhoto(c) ? undefined : c);
  };

  const box = stage && frame ? { left: (stage.width - frame.width) / 2, top: (stage.height - frame.height) / 2, ...frame } : null;
  const w = photo.width * base * SHARP;
  const h = photo.height * base * SHARP;

  return (
    <View style={[styles.fill, { backgroundColor: t.c.stage, paddingTop: insets.top + 8, paddingBottom: Math.max(insets.bottom, 16) }]}>
      <View style={styles.top}>
        <IconButton icon="close" label="Cancel" tone="glass" size={44} onPress={onCancel} />
        <AppText variant="headline" color={t.c.onImage} accessibilityRole="header">
          {spec.title}
        </AppText>
        <View style={{ width: 44 }} />
      </View>

      <View
        ref={stageRef}
        style={[styles.stage, NO_PAGE_ZOOM]}
        testID="crop-stage"
        onLayout={e => {
          const { width, height } = e.nativeEvent.layout;
          setStage({ width, height });
          stageRef.current?.measureInWindow((px, py, pw, ph) => {
            centre.current = { x: px + pw / 2, y: py + ph / 2 };
          });
        }}
        {...pan.panHandlers}
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel="Photo framing"
        accessibilityHint="Swipe up or down to zoom. Drag to move the photo."
        accessibilityValue={{ text: `${Math.round(zoomState * 100)}% zoom` }}
        accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
        onAccessibilityAction={e => zoomBy(e.nativeEvent.actionName === 'increment' ? ZOOM_STEP : 1 / ZOOM_STEP)}
      >
        {box && stage && frame ? (
          <>
            {canFit ? (
              <View pointerEvents="none" style={[styles.clip, box]}>
                <Image source={{ uri }} blurRadius={24} resizeMode="cover" style={StyleSheet.absoluteFill} accessibilityIgnoresInvertColors />
                <View style={[StyleSheet.absoluteFill, { backgroundColor: t.c.scrim }]} />
              </View>
            ) : null}
            <Animated.View
              pointerEvents="none"
              style={{
                position: 'absolute',
                width: w,
                height: h,
                left: (stage.width - w) / 2,
                top: (stage.height - h) / 2,
                transform: [{ translateX: x }, { translateY: y }, { scale: Animated.divide(zoom, SHARP) }],
              }}
            >
              <Image source={{ uri }} style={styles.image} resizeMode="stretch" resizeMethod="resize" accessibilityIgnoresInvertColors />
            </Animated.View>
            <Mask stage={stage} box={box} round={spec.round} guide={spec.squareGuide} grid={touching} />
          </>
        ) : null}
      </View>

      <View style={styles.bottom}>
        {spec.squareGuide ? (
          <AppText variant="caption" color={t.c.onImage} align="center">
            Lists show the whole frame. The event page shows the dashed middle.
          </AppText>
        ) : null}
        {spec.ratios.length > 1 ? (
          <View style={styles.row}>
            {spec.ratios.map((r, i) => (
              <Chip key={r.label} label={r.label} selected={i === ratioIndex} onPress={() => setRatioIndex(i)} />
            ))}
          </View>
        ) : null}
        <View style={styles.row}>
          <IconButton icon="remove" label="Zoom out" tone="glass" size={44} disabled={zoomState <= minZoom + 0.001} onPress={() => zoomBy(1 / ZOOM_STEP)} />
          <IconButton icon="add" label="Zoom in" tone="glass" size={44} disabled={zoomState >= MAX_ZOOM - 0.001} onPress={() => zoomBy(ZOOM_STEP)} />
          {canFit ? (
            <Chip label={fitted ? 'Fill the frame' : 'Fit whole photo'} onPress={() => settle({ zoom: fitted ? 1 : minZoom, x: 0, y: 0 })} />
          ) : null}
        </View>
        <Button title="Use photo" size="lg" fullWidth onPress={done} disabled={!frame} />
      </View>
    </View>
  );
}

function Mask({ stage, box, round, guide, grid }: { stage: Size; box: Size & { left: number; top: number }; round?: boolean; guide?: boolean; grid: boolean }) {
  const t = useTheme();
  const { left, top, width, height } = box;
  const r = width / 2;
  const hole = round
    ? `M${left} ${top + r}a${r} ${r} 0 1 0 ${width} 0a${r} ${r} 0 1 0 ${-width} 0Z`
    : `M${left} ${top}h${width}v${height}h${-width}Z`;
  const side = Math.min(width, height);
  const lines = [1, 2].map(i => `M${left + (width * i) / 3} ${top}v${height}M${left} ${top + (height * i) / 3}h${width}`).join('');
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <Svg width={stage.width} height={stage.height}>
        <Path d={`M0 0h${stage.width}v${stage.height}h${-stage.width}Z${hole}`} fill={t.c.stage} fillOpacity={0.75} fillRule="evenodd" />
        {grid && !round ? <Path d={lines} stroke={t.c.onImageMuted} strokeWidth={StyleSheet.hairlineWidth} fill="none" /> : null}
        {guide ? (
          <Rect x={left + (width - side) / 2} y={top} width={side} height={height} stroke={t.c.onImage} strokeWidth={1} strokeDasharray="5 5" fill="none" />
        ) : null}
        <Path d={hole} stroke={t.c.onImage} strokeWidth={1.5} fill="none" />
      </Svg>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16 },
  stage: { flex: 1, overflow: 'hidden' },
  clip: { position: 'absolute', overflow: 'hidden' },
  image: { width: '100%', height: '100%' },
  bottom: { gap: 16, paddingHorizontal: 20, paddingTop: 12 },
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'center', gap: 10 },
});
