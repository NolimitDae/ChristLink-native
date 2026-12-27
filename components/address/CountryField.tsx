import React, { useState } from 'react';
import { FlatList, Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../contexts/ThemeContext';
import { countryName, searchCountries } from '../../lib/countries';
import { haptic } from '../../lib/haptics';
import { AppText, BottomSheet, Field } from '../ui';

/** A field that opens a searchable list of countries. `value` is the two-letter code, '' for none. */
export function CountryField({ value, onChange }: { value: string; onChange: (code: string) => void }) {
  const t = useTheme();
  const { height } = useWindowDimensions();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const name = countryName(value);
  const close = () => setOpen(false);

  return (
    <View style={{ gap: 6 }}>
      <AppText variant="caption" tone="muted" style={{ fontSize: 13 }}>
        Country
      </AppText>
      <Pressable
        onPress={() => {
          setQuery('');
          setOpen(true);
        }}
        accessibilityRole="button"
        accessibilityLabel={`Country, ${name ?? 'not chosen'}`}
        accessibilityHint="Opens the list of countries"
        style={({ pressed }) => [styles.box, { backgroundColor: t.c.surface, borderColor: t.c.border, borderRadius: t.radius.md, opacity: pressed ? 0.7 : 1 }]}
      >
        <AppText variant="body" tone={name ? undefined : 'faint'} numberOfLines={1} style={{ flex: 1 }}>
          {name ?? 'Choose a country'}
        </AppText>
        <Ionicons name="chevron-down" size={18} color={t.c.textFaint} />
      </Pressable>
      <BottomSheet visible={open} onClose={close} title="Country" scroll={false}>
        <Field value={query} onChangeText={setQuery} placeholder="Search countries" accessibilityLabel="Search countries" autoCorrect={false} />
        <FlatList
          data={searchCountries(query)}
          keyExtractor={([code]) => code}
          // Leaves room for the keyboard on the smallest phones
          style={{ height: height * 0.38, marginTop: t.space.xs }}
          keyboardShouldPersistTaps="handled"
          initialNumToRender={14}
          ListEmptyComponent={
            <AppText variant="callout" tone="muted" style={{ paddingVertical: t.space.md }}>
              No country matches “{query.trim()}”.
            </AppText>
          }
          renderItem={({ item: [code, label] }) => (
            <Pressable
              onPress={() => {
                haptic.tap();
                onChange(code);
                close();
              }}
              accessibilityRole="button"
              accessibilityState={{ selected: code === value }}
              style={({ pressed }) => [styles.row, { borderBottomColor: t.c.border, opacity: pressed ? 0.6 : 1 }]}
            >
              <AppText variant="body" style={{ flex: 1 }}>
                {label}
              </AppText>
              {code === value ? <Ionicons name="checkmark" size={20} color={t.c.goldText} /> : null}
            </Pressable>
          )}
        />
      </BottomSheet>
    </View>
  );
}

const styles = StyleSheet.create({
  box: { flexDirection: 'row', alignItems: 'center', borderWidth: 1, paddingHorizontal: 14, gap: 8, minHeight: 50 },
  row: { flexDirection: 'row', alignItems: 'center', minHeight: 48, borderBottomWidth: StyleSheet.hairlineWidth, gap: 8 },
});
