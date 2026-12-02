import React, { useEffect, useRef, useState } from 'react';
import { Animated, Easing, StyleSheet } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { useTheme } from '../../contexts/ThemeContext';
import { SPRING } from '../../lib/motion';
import { MARK } from './logoArt';

/** Same ground, colors and size as the native splash (app.json expo-splash-screen, scripts/brand/build-brand.mjs). */
const SPLASH_BG = '#0E0C0A';
const IVORY = '#F6EFE3';
const GOLD = '#C9A84C';
const MARK_HEIGHT = 200 * 0.9;
const MARK_WIDTH = MARK_HEIGHT * MARK.aspect;

/**
 * Takes over from the native splash with the logo in exactly the same place, then animates it away once the app
 * is ready: the cross glints, the mark draws in a breath and opens out while the ground fades to the first screen.
 * Reduce Motion: a plain fade. Not used on the web (public/index.html has its own first paint).
 */
export function AnimatedSplash({ ready }: { ready: boolean }) {
  const t = useTheme();
  const [done, setDone] = useState(false);
  const cross = useRef(new Animated.Value(1)).current;
  const mark = useRef(new Animated.Value(1)).current;
  const fade = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    if (!ready) return;
    const finish = () => setDone(true);
    if (t.reduceMotion) {
      Animated.timing(fade, { toValue: 0, duration: 250, useNativeDriver: true }).start(finish);
      return;
    }
    const anim = Animated.sequence([
      Animated.delay(60),
      // The cross glints
      Animated.timing(cross, { toValue: 1.14, duration: 200, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
      Animated.spring(cross, { toValue: 1, ...SPRING.pop, useNativeDriver: true }),
      // A breath in, then the mark opens out as the app shows through
      Animated.timing(mark, { toValue: 0.9, duration: 180, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
      Animated.parallel([
        Animated.timing(mark, { toValue: 2.2, duration: 420, easing: Easing.in(Easing.cubic), useNativeDriver: true }),
        Animated.timing(fade, { toValue: 0, duration: 380, delay: 60, easing: Easing.in(Easing.quad), useNativeDriver: true }),
      ]),
    ]);
    anim.start(finish);
    return () => anim.stop();
  }, [ready, t.reduceMotion, cross, mark, fade]);

  if (done) return null;
  return (
    <Animated.View
      pointerEvents={ready ? 'none' : 'auto'}
      importantForAccessibility="no-hide-descendants"
      accessibilityElementsHidden
      style={[StyleSheet.absoluteFill, styles.ground, { opacity: fade }]}
    >
      <Animated.View style={{ width: MARK_WIDTH, height: MARK_HEIGHT, transform: [{ scale: mark }] }}>
        <Svg width={MARK_WIDTH} height={MARK_HEIGHT} viewBox={MARK.viewBox} style={StyleSheet.absoluteFill}>
          <Path d={MARK.ring} fill={IVORY} />
        </Svg>
        <Animated.View style={[StyleSheet.absoluteFill, { transform: [{ scale: cross }] }]}>
          <Svg width={MARK_WIDTH} height={MARK_HEIGHT} viewBox={MARK.viewBox}>
            <Path d={MARK.bar} fill={GOLD} />
            <Path d={MARK.stem} fill={GOLD} />
          </Svg>
        </Animated.View>
      </Animated.View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  ground: { backgroundColor: SPLASH_BG, alignItems: 'center', justifyContent: 'center', zIndex: 1000 },
});
