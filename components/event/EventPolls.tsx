import React, { useCallback, useEffect, useState } from 'react';
import { Pressable, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../contexts/ThemeContext';
import { useToast } from '../../contexts/ToastContext';
import { createEventPoll, deletePoll, getEventPolls, setPollClosed, unvotePoll, votePoll } from '../../lib/api';
import { haptic } from '../../lib/haptics';
import { logger } from '../../lib/logger';
import type { EventPoll } from '../../lib/types';
import { confirmAction } from '../admin/confirm';
import { cleanPoll, POLL_MAX_OPTIONS, POLL_MIN_OPTIONS } from '../../lib/polls';

export { cleanPoll } from '../../lib/polls';
import { AppText, Button, Card, Field, SectionHeader } from '../ui';

/** Question and choices, used when creating an event and from the event page. */
export function PollEditor({
  question,
  options,
  onChange,
  error,
}: {
  question: string;
  options: string[];
  onChange: (next: { question: string; options: string[] }) => void;
  error?: string | null;
}) {
  const t = useTheme();
  return (
    <View style={{ gap: t.space.sm }}>
      <Field label="Question" value={question} onChangeText={q => onChange({ question: q, options })} placeholder="Which book should we study next?" maxLength={200} />
      {options.map((o, i) => (
        <View key={i} style={{ flexDirection: 'row', alignItems: 'flex-end', gap: t.space.xs }}>
          <Field
            label={`Choice ${i + 1}`}
            value={o}
            onChangeText={v => onChange({ question, options: options.map((x, j) => (j === i ? v : x)) })}
            maxLength={80}
            containerStyle={{ flex: 1 }}
          />
          {options.length > POLL_MIN_OPTIONS ? (
            <Pressable
              onPress={() => onChange({ question, options: options.filter((_, j) => j !== i) })}
              accessibilityRole="button"
              accessibilityLabel={`Remove choice ${i + 1}`}
              hitSlop={8}
              style={{ minHeight: 50, minWidth: 44, alignItems: 'center', justifyContent: 'center' }}
            >
              <Ionicons name="close-circle-outline" size={22} color={t.c.textMuted} />
            </Pressable>
          ) : null}
        </View>
      ))}
      {options.length < POLL_MAX_OPTIONS ? (
        <Button title="Add a choice" icon="add" variant="ghost" size="sm" onPress={() => onChange({ question, options: [...options, ''] })} style={{ alignSelf: 'flex-start' }} />
      ) : null}
      {error ? (
        <AppText variant="caption" tone="danger">
          {error}
        </AppText>
      ) : null}
    </View>
  );
}

function PollCard({
  poll,
  isHost,
  token,
  onChange,
  onRemoved,
  requireAuth,
}: {
  poll: EventPoll;
  isHost: boolean;
  token?: string;
  onChange: (p: EventPoll) => void;
  onRemoved: () => void;
  requireAuth: () => string | null;
}) {
  const t = useTheme();
  const { showToast } = useToast();
  const [busy, setBusy] = useState(false);
  const voted = !!poll.my_vote;
  // Results show once you've voted, when the poll is closed, and always to the host
  const showResults = voted || poll.closed || isHost;

  const run = async (fn: () => Promise<EventPoll>) => {
    setBusy(true);
    try {
      onChange(await fn());
      haptic.tap();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not update the poll', 'error');
    } finally {
      setBusy(false);
    }
  };

  const choose = (optionId: string) => {
    if (poll.closed || busy) return;
    const tk = requireAuth();
    if (!tk) return;
    run(() => (poll.my_vote === optionId ? unvotePoll(poll.id, tk) : votePoll(poll.id, optionId, tk)));
  };

  return (
    <Card style={{ gap: t.space.sm }}>
      <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: t.space.xs }}>
        <Ionicons name="stats-chart-outline" size={20} color={t.c.goldText} style={{ marginTop: 2 }} />
        <AppText variant="bodyStrong" style={{ flex: 1 }}>
          {poll.question}
        </AppText>
      </View>
      {poll.options.map(o => {
        const pct = poll.total_votes ? Math.round((o.votes / poll.total_votes) * 100) : 0;
        const mine = poll.my_vote === o.id;
        return (
          <Pressable
            key={o.id}
            onPress={() => choose(o.id)}
            disabled={poll.closed || busy}
            accessibilityRole="radio"
            accessibilityState={{ selected: mine, disabled: poll.closed }}
            accessibilityLabel={`${o.label}${showResults ? `, ${pct} percent, ${o.votes} ${o.votes === 1 ? 'vote' : 'votes'}` : ''}`}
            style={({ pressed }) => ({
              minHeight: 44,
              borderRadius: t.radius.md,
              borderWidth: 1,
              borderColor: mine ? t.c.gold : t.c.border,
              overflow: 'hidden',
              justifyContent: 'center',
              opacity: pressed ? 0.75 : 1,
            })}
          >
            {showResults ? <View style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: `${pct}%`, backgroundColor: t.c.goldDim }} /> : null}
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space.xs, paddingHorizontal: t.space.sm, paddingVertical: t.space.xs }}>
              {mine ? <Ionicons name="checkmark-circle" size={18} color={t.c.gold} /> : null}
              <AppText variant="callout" style={{ flex: 1 }}>
                {o.label}
              </AppText>
              {showResults ? (
                <AppText variant="callout" tone="muted">
                  {pct}%
                </AppText>
              ) : null}
            </View>
          </Pressable>
        );
      })}
      <AppText variant="caption" tone="faint">
        {poll.total_votes} {poll.total_votes === 1 ? 'vote' : 'votes'}
        {poll.closed ? ' · Closed' : voted ? ' · Tap your choice again to take it back' : ''}
      </AppText>
      {isHost && token ? (
        <View style={{ flexDirection: 'row', gap: t.space.xs }}>
          <Button title={poll.closed ? 'Reopen' : 'Close poll'} variant="secondary" size="sm" disabled={busy} onPress={() => run(() => setPollClosed(poll.id, !poll.closed, token))} />
          <Button
            title="Delete"
            variant="ghost"
            size="sm"
            disabled={busy}
            onPress={async () => {
              if (!(await confirmAction('Delete this poll?', 'Its votes are deleted too.', 'Delete'))) return;
              try {
                await deletePoll(poll.id, token);
                onRemoved();
              } catch (err) {
                showToast(err instanceof Error ? err.message : 'Could not delete the poll', 'error');
              }
            }}
          />
        </View>
      ) : null}
    </Card>
  );
}

/**
 * Polls on an event page: everyone sees them, signed-in people vote (one choice, changeable until closed), the host can
 * add, close and delete. Hidden entirely when there are none and the viewer isn't the host.
 */
export function EventPolls({ eventId, isHost, token, requireAuth }: { eventId: string; isHost: boolean; token?: string; requireAuth: () => string | null }) {
  const t = useTheme();
  const { showToast } = useToast();
  const [polls, setPolls] = useState<EventPoll[] | null>(null);
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState({ question: '', options: ['', ''] });
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    try {
      setPolls(await getEventPolls(eventId, token));
    } catch (err) {
      logger.info('Polls unavailable', { error: String(err) });
      setPolls([]);
    }
  }, [eventId, token]);

  useEffect(() => {
    load();
  }, [load]);

  if (!polls || (polls.length === 0 && !isHost)) return null;

  const save = async () => {
    if (!token) return;
    const clean = cleanPoll(draft.question, draft.options);
    if (typeof clean === 'string') {
      setError(clean);
      return;
    }
    setSaving(true);
    try {
      const p = await createEventPoll(eventId, clean, token);
      setPolls(prev => [...(prev ?? []), p]);
      setAdding(false);
      setDraft({ question: '', options: ['', ''] });
      setError(null);
      haptic.success();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not add the poll', 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <View style={{ gap: t.space.sm }}>
      <SectionHeader title={polls.length > 1 ? 'Polls' : 'Poll'} />
      {polls.map(p => (
        <PollCard
          key={p.id}
          poll={p}
          isHost={isHost}
          token={token}
          requireAuth={requireAuth}
          onChange={next => setPolls(prev => (prev ?? []).map(x => (x.id === next.id ? next : x)))}
          onRemoved={() => setPolls(prev => (prev ?? []).filter(x => x.id !== p.id))}
        />
      ))}
      {isHost ? (
        adding ? (
          <Card style={{ gap: t.space.sm }}>
            <PollEditor question={draft.question} options={draft.options} onChange={setDraft} error={error} />
            <View style={{ flexDirection: 'row', gap: t.space.xs }}>
              <Button title="Add poll" size="sm" onPress={save} loading={saving} />
              <Button title="Cancel" variant="ghost" size="sm" onPress={() => setAdding(false)} />
            </View>
          </Card>
        ) : polls.length < 5 ? (
          <Button title="Add a poll" icon="stats-chart-outline" variant="secondary" size="sm" onPress={() => setAdding(true)} style={{ alignSelf: 'flex-start' }} />
        ) : null
      ) : null}
    </View>
  );
}
