import React from 'react';
import { StyleSheet, View } from 'react-native';
import { Button } from '../ui';

/** Shown over a list when new rows arrive while someone is reading further down, instead of pushing their place away. */
export function NewItemsPill({ count, noun, onPress }: { count: number; noun: string; onPress: () => void }) {
  if (count === 0) return null;
  return (
    <View style={styles.wrap} pointerEvents="box-none">
      <Button title={`${count} new ${noun}${count === 1 ? '' : 's'}`} size="sm" onPress={onPress} accessibilityHint="Goes to the top" />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', top: 8, left: 0, right: 0, alignItems: 'center', zIndex: 5 },
});
