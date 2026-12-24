import React, { useState } from 'react';
import { Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import type { TypeVariant } from '../../lib/theme';
import { AppText, type TextTone } from '../ui/AppText';

interface ExpandableTextProps {
  text: string;
  /** Lines shown before "Read more" */
  lines: number;
  variant?: TypeVariant;
  tone?: TextTone;
  /** What the button opens, for VoiceOver ("Read more of Grace's prayer") */
  label: string;
  style?: StyleProp<ViewStyle>;
}

/** Whether the text could need more than `lines` lines even in a narrow column with large type; skips measuring short text. */
function mightOverflow(text: string, lines: number): boolean {
  return text.length / 10 + text.split('\n').length > lines;
}

/**
 * Text cut to a few lines, with a "Read more" button only when something is actually hidden. It compares the cut text's
 * height with an invisible full copy, so it stays right for any column width and text size.
 */
export function ExpandableText({ text, lines, variant = 'callout', tone, label, style }: ExpandableTextProps) {
  const [expanded, setExpanded] = useState(false);
  const [shownH, setShownH] = useState(0);
  const [fullH, setFullH] = useState(0);
  const measure = mightOverflow(text, lines);
  const cut = measure && shownH > 0 && fullH > shownH + 2;

  return (
    <View style={style}>
      <View style={styles.clip}>
        <AppText
          variant={variant}
          tone={tone}
          numberOfLines={expanded ? undefined : lines}
          onLayout={e => {
            if (!expanded) setShownH(e.nativeEvent.layout.height);
          }}
        >
          {text}
        </AppText>
        {measure ? (
          <View style={styles.ghost} pointerEvents="none" aria-hidden accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
            <AppText variant={variant} testID="full-copy" onLayout={e => setFullH(e.nativeEvent.layout.height)}>
              {text}
            </AppText>
          </View>
        ) : null}
      </View>
      {cut ? (
        <Pressable
          onPress={() => setExpanded(e => !e)}
          accessibilityRole="button"
          accessibilityState={{ expanded }}
          accessibilityLabel={expanded ? `Show less of ${label}` : `Read more of ${label}`}
          style={({ pressed }) => [styles.button, { opacity: pressed ? 0.6 : 1 }]}
        >
          <AppText variant="caption" tone="gold">
            {expanded ? 'Show less' : 'Read more'}
          </AppText>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  clip: { overflow: 'hidden' },
  ghost: { position: 'absolute', top: 0, left: 0, right: 0, opacity: 0 },
  button: { minHeight: 44, minWidth: 44, justifyContent: 'center', alignSelf: 'flex-start' },
});
