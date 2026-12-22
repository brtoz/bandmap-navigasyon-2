import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon, IconButton } from '@/components/ui';
import { t } from '@/i18n';
import { geocoding } from '@/services';
import { useNavigation } from '@/store/navigationStore';
import { colors, radius, spacing } from '@/theme';
import type { Place } from '@/types';

type Status = 'idle' | 'loading' | 'done' | 'error';

/** Suggestions start after this many characters and this long a pause in typing. */
const SUGGEST_MIN_LENGTH = 3;
const SUGGEST_DELAY_MS = 500;

export default function SearchScreen() {
  const insets = useSafeAreaInsets();
  const [query, setQuery] = useState('');
  const [searched, setSearched] = useState('');
  const [results, setResults] = useState<Place[]>([]);
  const [status, setStatus] = useState<Status>('idle');
  const pending = useRef<AbortController | null>(null);
  const suggestTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const run = async (text: string, whileTyping = false) => {
    const q = text.trim();
    if (q.length === 0) return;
    // A submitted search must not be cut off by the suggestion still waiting for the same text.
    clearTimeout(suggestTimer.current);
    pending.current?.abort();
    const abort = new AbortController();
    pending.current = abort;
    setStatus('loading');
    try {
      const near = useNavigation.getState().location ?? undefined;
      const places = await geocoding.search(q, { near, signal: abort.signal, whileTyping });
      if (abort.signal.aborted) return;
      setResults(places);
      setSearched(q);
      setStatus('done');
    } catch {
      if (abort.signal.aborted) return;
      // A failed suggestion is not worth an error: the hint asks the user to submit instead.
      setStatus(whileTyping ? 'idle' : 'error');
    }
  };
  const submit = () => run(query);

  // Suggestions while typing, when the search service in use permits a request per pause in
  // typing. Otherwise the search runs only when submitted.
  useEffect(() => {
    if (!geocoding.allowsAutocomplete || query.trim().length < SUGGEST_MIN_LENGTH) return;
    const timer = setTimeout(() => void run(query, true), SUGGEST_DELAY_MS);
    suggestTimer.current = timer;
    return () => clearTimeout(timer);
    // Only the text matters here: `run` reads refs and its argument.
  }, [query]);

  useEffect(() => () => pending.current?.abort(), []);

  // An answer for text that has since been deleted must not appear under the new text.
  const changeQuery = (text: string) => {
    setQuery(text);
    if (text.trim().length < SUGGEST_MIN_LENGTH) {
      pending.current?.abort();
      setStatus('idle');
    }
  };

  const choose = (place: Place) => {
    useNavigation.getState().setDestination(place);
    router.replace('/route');
  };

  return (
    <View style={[styles.screen, { paddingTop: insets.top + spacing.md }]}>
      <View style={styles.bar}>
        <IconButton icon="arrow-left" label={t('back')} onPress={() => router.back()} />
        <TextInput
          autoFocus
          value={query}
          onChangeText={changeQuery}
          onSubmitEditing={() => void submit()}
          placeholder={t('searchPlaceholder')}
          placeholderTextColor={colors.textMuted}
          returnKeyType="search"
          style={styles.input}
        />
        <IconButton icon="magnify" label={t('search')} onPress={() => void submit()} />
      </View>

      <Pressable onPress={() => router.push('/pick')} style={({ pressed }) => [styles.row, pressed && { opacity: 0.7 }]}>
        <Icon name="map-marker-radius" color={colors.accent} />
        <Text style={styles.rowTitle}>{t('chooseOnMap')}</Text>
      </Pressable>

      {status === 'loading' ? <ActivityIndicator color={colors.accent} style={{ marginTop: spacing.xl }} /> : null}
      {status === 'idle' ? <Text style={styles.message}>{t(geocoding.allowsAutocomplete ? 'searchHintTyping' : 'searchHint')}</Text> : null}
      {status === 'error' ? <Text style={[styles.message, { color: colors.danger }]}>{t('searchFailed')}</Text> : null}
      {status === 'done' && results.length === 0 ? <Text style={styles.message}>{t('searchEmpty', { query: searched })}</Text> : null}

      {status === 'done' ? (
        <FlatList
          data={results}
          keyExtractor={(p) => p.id}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ paddingBottom: insets.bottom + spacing.xl }}
          renderItem={({ item }) => (
            <Pressable onPress={() => choose(item)} style={({ pressed }) => [styles.row, pressed && { opacity: 0.7 }]}>
              <Icon name="map-marker" color={colors.textMuted} />
              <View style={{ flex: 1 }}>
                <Text style={styles.rowTitle} numberOfLines={1}>{item.name}</Text>
                {item.detail ? <Text style={styles.rowDetail} numberOfLines={2}>{item.detail}</Text> : null}
              </View>
            </Pressable>
          )}
          ListFooterComponent={<Text style={styles.attribution}>{geocoding.name} · © OpenStreetMap contributors</Text>}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background, paddingHorizontal: spacing.lg },
  bar: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginBottom: spacing.md },
  input: {
    flex: 1, minWidth: 0, minHeight: 48, borderRadius: radius.lg, backgroundColor: colors.surfaceRaised,
    color: colors.text, fontSize: 17, paddingHorizontal: spacing.lg,
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 60, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  rowTitle: { color: colors.text, fontSize: 16, fontWeight: '600' },
  rowDetail: { color: colors.textMuted, fontSize: 13, marginTop: 2 },
  message: { color: colors.textMuted, fontSize: 15, marginTop: spacing.xl, textAlign: 'center' },
  attribution: { color: colors.textMuted, fontSize: 11, marginTop: spacing.md, textAlign: 'center' },
});
