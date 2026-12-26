/**
 * History tab — every scan of the signed-in user.
 *
 * FLOW: useScans(200) -> all scans -> filtered by the chips (outcome) and the
 * search box (patient code) -> one <ScanRow /> each; tapping a row opens scan/[id].tsx.
 */
import { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text } from 'react-native';
import { COLORS, FONTS, RADIUS, SPACING } from '@/design_theme/theme';
import { Banner, EmptyState, Header, Loading, Screen, TextField } from '@/ui_components/ui';
import { ScanRow } from '@/ui_components/ScanRow';
import { useScans } from '@/scan_data_hooks/useScans';
import { matchesHistoryFilter, type HistoryFilter } from '@/app_logic/records';

// The filter chips above the list.
const FILTERS: { key: HistoryFilter; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'fracture', label: 'Fracture suggested' },
  { key: 'clear', label: 'No fracture' },
  { key: 'review', label: 'Needs review' },
  { key: 'pending', label: 'In progress' },
  { key: 'failed', label: 'Failed' },
];
type FilterKey = HistoryFilter;

export default function History() {
  const { items, error, refreshing, refresh } = useScans(200);
  const [filter, setFilter] = useState<FilterKey>('all');
  const [query, setQuery] = useState('');

  // The scans that match the search text and the selected chip.
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (items ?? []).filter((s) => {
      if (q && !(s.patient?.patient_code ?? '').toLowerCase().includes(q)) return false;
      return matchesHistoryFilter(s, filter);
    });
  }, [items, filter, query]);

  return (
    <Screen onRefresh={refresh} refreshing={refreshing} tabs>
      <Header title="History" subtitle={items ? (filter === 'all' && !query.trim() ? `${items.length} scan${items.length === 1 ? '' : 's'}` : `${shown.length} of ${items.length} scans`) : undefined} />
      <TextField label="Search by patient code" hideLabel icon="search-outline" placeholder="Patient code" value={query} onChangeText={setQuery} autoCapitalize="characters" />
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.filterBar} contentContainerStyle={styles.filters}>
        {FILTERS.map((f) => (
          <Pressable
            key={f.key}
            onPress={() => setFilter(f.key)}
            style={[styles.filter, filter === f.key && styles.filterOn]}
            accessibilityRole="button"
            accessibilityLabel={f.label}
            accessibilityState={{ selected: filter === f.key }}>
            <Text style={[styles.filterText, filter === f.key && { color: '#FFFFFF' }]}>{f.label}</Text>
          </Pressable>
        ))}
      </ScrollView>
      {error ? <Banner kind="error" message={error} /> : null}
      {!items && !error ? <Loading /> : null}
      {items && shown.length === 0 ? (
        <EmptyState icon="file-tray-outline" title="Nothing here" body={items.length ? 'No scans match this filter.' : 'Start a new scan from Home.'} />
      ) : null}
      {shown.map((s) => <ScanRow key={s.id} item={s} />)}
    </Screen>
  );
}

const styles = StyleSheet.create({
  // A horizontal ScrollView grows to fill the page by default, which stretched the chips into tall
  // ovals (test report item 10). flexGrow 0 keeps the bar as tall as its chips.
  filterBar: { flexGrow: 0, flexShrink: 0 },
  filters: { gap: SPACING.sm, paddingBottom: SPACING.base, alignItems: 'center' },
  filter: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: RADIUS.full, borderWidth: 1, borderColor: COLORS.surfaceBorder, backgroundColor: COLORS.surfaceLow, minHeight: 36, justifyContent: 'center' },
  filterOn: { borderColor: COLORS.primary, backgroundColor: COLORS.primary },
  filterText: { fontFamily: FONTS.semibold, fontSize: 12, color: COLORS.textPrimary },
});
