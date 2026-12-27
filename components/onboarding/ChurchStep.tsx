import React, { useEffect, useState } from 'react';
import { Pressable, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { makeStyles, useTheme } from '../../contexts/ThemeContext';
import { useAuth } from '../../contexts/AuthContext';
import { useToast } from '../../contexts/ToastContext';
import { churchPlace } from '../church/churchFormat';
import { AddChurchSheet, type NewChurchDraft } from '../church/AddChurchSheet';
import { createChurchFromDraft, PENDING_NEW_CHURCH_ID, setPendingNewChurch } from './pendingChurch';
import { FeatureError, searchChurches } from '../../lib/features';
import type { Church } from '../../lib/types';
import { AppText, EmptyState, Field, LineArt, Skeleton } from '../ui';
import { AppIcon } from '../icons/AppIcon';
import { loadFailure, type LoadFailure } from '../../lib/loadFailure';

const DEBOUNCE_MS = 300;

export function ChurchStep({ selectedId, onSelect }: { selectedId: string | null; onSelect: (church: Church | null) => void }) {
  const t = useTheme();
  const s = useStyles();
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<Church[] | null>(null);
  const [notSetUp, setNotSetUp] = useState(false);
  const [failed, setFailed] = useState<LoadFailure | null>(null);
  const { session } = useAuth();
  const { showToast } = useToast();
  const [adding, setAdding] = useState(false);
  // The church this person just added: shown first and selected, even if search doesn't return it
  const [added, setAdded] = useState<Church | null>(null);

  const addChurch = async (draft: NewChurchDraft) => {
    if (!session) {
      // Guests: remember it; it's created and set as their Home Church right after they sign in
      await setPendingNewChurch(draft);
      const pending = { id: PENDING_NEW_CHURCH_ID, name: draft.name, city: draft.city, state: draft.state, country: draft.country, denomination: draft.denomination, verified: false } as Church;
      setAdded(pending);
      onSelect(pending);
      setAdding(false);
      return;
    }
    try {
      const church = await createChurchFromDraft(draft);
      setAdded(church);
      onSelect(church);
      setAdding(false);
      showToast(draft.leads ? `${church.name} is listed. Add service times from its page.` : `${church.name} is listed`, 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not add the church', 'error');
    }
  };

  const shown = added ? [added, ...(results ?? []).filter(c => c.id !== added.id)] : results;

  useEffect(() => {
    let cancelled = false;
    const id = setTimeout(async () => {
      try {
        const rows = await searchChurches(query, 12);
        if (!cancelled) {
          setResults(rows);
          setFailed(null);
        }
      } catch (err) {
        if (cancelled) return;
        if (err instanceof FeatureError && err.notSetUp) setNotSetUp(true);
        else setFailed(loadFailure(err));
        setResults([]);
      }
    }, DEBOUNCE_MS);
    return () => {
      cancelled = true;
      clearTimeout(id);
    };
  }, [query]);

  if (notSetUp) {
    return (
      <View style={s.center}>
        <LineArt name="church" size={120} />
        <AppText variant="title2" align="center" style={{ marginTop: t.space.md }}>
          Find your Home Church
        </AppText>
        <AppText variant="body" tone="muted" align="center" style={{ marginTop: t.space.xs, maxWidth: 300 }}>
          You can choose a Home Church later from your profile. Tap Next to continue.
        </AppText>
      </View>
    );
  }

  return (
    <View style={{ flex: 1, gap: t.space.sm }}>
      <AppText variant="title1">Find your Home Church</AppText>
      <AppText variant="body" tone="muted">
        See its services, prayers and serve opportunities first. You can change this anytime.
      </AppText>
      <Field
        value={query}
        onChangeText={setQuery}
        placeholder="Search by church name or city"
        autoCorrect={false}
        returnKeyType="search"
        accessibilityLabel="Search churches"
        left={<Ionicons name="search" size={18} color={t.c.textFaint} style={{ alignSelf: 'center' }} />}
      />
      <View style={{ flex: 1, gap: t.space.xs }}>
        {shown === null ? (
          <View style={{ gap: t.space.xs }} accessibilityLabel="Loading churches">
            <Skeleton height={56} radius={t.radius.md} />
            <Skeleton height={56} radius={t.radius.md} />
            <Skeleton height={56} radius={t.radius.md} />
          </View>
        ) : shown.length === 0 ? (
          <EmptyState
            compact
            art="church"
            title={failed ? "Couldn't search churches" : 'No churches found'}
            body={
              failed === 'offline'
                ? 'Check your connection. You can choose later.'
                : failed
                  ? 'Something went wrong on our side. You can choose later.'
                  : 'Try another name or city, or add your church.'
            }
            actionLabel={failed ? undefined : 'Add your church'}
            onAction={failed ? undefined : () => setAdding(true)}
          />
        ) : (
          shown.slice(0, 6).map(c => {
            const selected = c.id === selectedId;
            return (
              <Pressable
                key={c.id}
                onPress={() => onSelect(selected ? null : c)}
                accessibilityRole="radio"
                accessibilityState={{ selected }}
                accessibilityLabel={`${c.name}${c.city ? `, ${c.city}` : ''}`}
                style={({ pressed }) => [s.row, selected && s.rowSelected, { opacity: pressed ? 0.75 : 1 }]}
              >
                <View style={s.rowIcon}>
                  <AppIcon name="church-outline" size={22} color={selected ? t.c.goldText : t.c.textMuted} />
                </View>
                <View style={{ flex: 1 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                    <AppText variant="bodyStrong" numberOfLines={1} style={{ flexShrink: 1 }}>
                      {c.name}
                    </AppText>
                    {c.verified ? <Ionicons name="checkmark-circle" size={14} color={t.c.goldText} accessibilityLabel="Verified" /> : null}
                  </View>
                  <AppText variant="caption" tone="muted" numberOfLines={1}>
                    {c.id === PENDING_NEW_CHURCH_ID
                      ? `${churchPlace(c)} · added when you sign in`
                      : [c.denomination, churchPlace(c)].filter(Boolean).join(' · ') || 'Church'}
                  </AppText>
                </View>
                <Ionicons name={selected ? 'radio-button-on' : 'radio-button-off'} size={22} color={selected ? t.c.gold : t.c.textFaint} />
              </Pressable>
            );
          })
        )}
        {shown && shown.length > 0 && !failed ? (
          <Pressable
            onPress={() => setAdding(true)}
            accessibilityRole="button"
            accessibilityLabel="Can't find your church? Add it"
            style={({ pressed }) => [s.addRow, { opacity: pressed ? 0.7 : 1 }]}
          >
            <Ionicons name="add-circle-outline" size={20} color={t.c.goldText} />
            <AppText variant="callout" tone="muted" style={{ flex: 1 }}>
              Can’t find your church?{' '}
              <AppText variant="callout" tone="gold" style={{ fontWeight: '600' }}>
                Add it
              </AppText>
            </AppText>
          </Pressable>
        ) : null}
      </View>
      <AddChurchSheet visible={adding} onClose={() => setAdding(false)} initialName={query} onSubmit={addChurch} />
    </View>
  );
}

const useStyles = makeStyles(t => ({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: t.space.sm,
    minHeight: 60,
    paddingHorizontal: t.space.sm,
    borderRadius: t.radius.md,
    borderWidth: 1,
    borderColor: t.c.border,
    backgroundColor: t.c.surface,
  },
  rowSelected: { borderColor: t.c.gold, backgroundColor: t.c.goldDim },
  addRow: { flexDirection: 'row', alignItems: 'center', gap: t.space.xs, minHeight: 48, paddingHorizontal: t.space.sm },
  rowIcon: { width: 28, alignItems: 'center', justifyContent: 'center' },
}));
