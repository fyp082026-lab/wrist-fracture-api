/**
 * Home tab.
 *
 * FLOW: useAuth() -> who is signed in (name, email, organisation);
 * useScans(50) -> the user's scans (app_logic/records.ts listScans) ->
 * summarize() -> the three counters; the 5 newest scans are listed with <ScanRow />.
 * "Start new scan" opens the scan form (scan/new.tsx) for a new patient; "Follow-up scan"
 * opens the patient list (follow-up/index.tsx) to scan an earlier patient again; the avatar
 * opens Profile.
 */
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { COLORS, FONTS, RADIUS, SPACING, TABULAR_NUMBERS } from '@/design_theme/theme';
import { Banner, Button, Card, EmptyState, Loading, Screen, styles as ui } from '@/ui_components/ui';
import { ScanRow } from '@/ui_components/ScanRow';
import { BrandMark } from '@/ui_components/BrandMark';
import { useAuth } from '@/auth_session/AuthContext';
import { useScans } from '@/scan_data_hooks/useScans';
import { summarize } from '@/app_logic/records';
import { initialsFromName } from '@/app_logic/format';

export default function Home() {
  const router = useRouter();
  const { profile, session } = useAuth();
  const { items, error, refreshing, refresh } = useScans(50);
  const user = session?.user;
  const name = profile?.full_name || user?.user_metadata?.full_name || '';
  // Counters for the tiles (null while the scans are still loading).
  const stats = items ? summarize(items) : null;

  return (
    <Screen onRefresh={refresh} refreshing={refreshing} tabs>
      <View style={styles.greeting}>
        <View style={{ flex: 1 }}>
          <Text style={styles.welcome}>Welcome</Text>
          <Text style={styles.name} numberOfLines={1} accessibilityRole="header">{name || user?.email || 'Add your name'}</Text>
          <Text style={ui.subtitle} numberOfLines={1}>{profile?.organisation || 'Organisation not set'}</Text>
        </View>
        <Pressable
          onPress={() => router.push('/profile')}
          style={styles.avatar}
          accessibilityRole="button"
          accessibilityLabel="Open profile">
          <Text style={styles.avatarText}>{initialsFromName(name || user?.email || '')}</Text>
        </Pressable>
      </View>

      <Card style={styles.hero}>
        <View style={{ flex: 1, gap: SPACING.sm }}>
          <Text style={styles.heroTitle}>New X-ray analysis</Text>
          <Text style={styles.heroBody}>
            Upload a pediatric wrist X-ray for AI-assisted fracture detection and bone age estimation.
          </Text>
          <View style={styles.heroActions}>
            <Button title="Start new scan" size="small" onPress={() => router.push('/scan/new')} style={{ marginTop: 0 }} />
            <Button title="Follow-up scan" size="small" variant="secondary" icon="git-compare-outline" onPress={() => router.push('/follow-up')} style={{ marginTop: 0 }} />
          </View>
        </View>
        <BrandMark size={104} />
      </Card>

      {error ? <Banner kind="error" message={error} /> : null}

      {stats ? (
        <View style={styles.stats}>
          <Stat label="Scans" value={stats.total} icon="scan-outline" />
          <Stat label="Fractures suggested" value={stats.fractures} icon="bandage-outline" />
          <Stat label="In progress" value={stats.pending} icon="hourglass-outline" />
        </View>
      ) : null}

      <View style={styles.sectionHead}>
        <Text style={styles.sectionTitle}>Recent scans</Text>
        {items && items.length > 0 ? (
          <Pressable onPress={() => router.push('/history')} hitSlop={8} accessibilityRole="link" accessibilityLabel="See all scans" style={styles.seeAll}>
            <Text style={ui.footerLead}>See all</Text>
            <Ionicons name="arrow-forward" size={16} color={COLORS.textPrimary} />
          </Pressable>
        ) : null}
      </View>

      {!items && !error ? <Loading /> : null}
      {items && items.length === 0 ? (
        <EmptyState icon="scan-outline" title="No scans yet" body="Your analysed X-rays will appear here." />
      ) : null}
      {items?.slice(0, 5).map((s) => <ScanRow key={s.id} item={s} />)}
    </Screen>
  );
}

/** One counter tile on the Home screen: icon in a rounded square, the number and its label. */
function Stat({ label, value, icon }: { label: string; value: number; icon: keyof typeof Ionicons.glyphMap }) {
  return (
    <View style={styles.stat} accessible accessibilityLabel={`${value} ${label}`}>
      <View style={styles.statIcon}>
        <Ionicons name={icon} size={20} color={COLORS.textPrimary} />
      </View>
      <Text style={[styles.statValue, TABULAR_NUMBERS]}>{value}</Text>
      <Text style={styles.statLabel} numberOfLines={2}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  greeting: { flexDirection: 'row', alignItems: 'center', gap: SPACING.md, paddingTop: SPACING.lg, marginBottom: SPACING.lg },
  welcome: { fontFamily: FONTS.regular, fontSize: 14, color: COLORS.textSecondary },
  name: { fontFamily: FONTS.bold, fontSize: 26, color: COLORS.textPrimary, letterSpacing: -0.3, marginVertical: 2 },
  avatar: {
    width: 56, height: 56, borderRadius: 28, backgroundColor: COLORS.surfaceLow, borderWidth: 1, borderColor: COLORS.surfaceBorderHigh,
    alignItems: 'center', justifyContent: 'center',
  },
  avatarText: { fontFamily: FONTS.bold, fontSize: 18, color: COLORS.textPrimary },
  hero: { flexDirection: 'row', alignItems: 'center', gap: SPACING.md, marginBottom: SPACING.base },
  heroTitle: { fontFamily: FONTS.bold, fontSize: 24, lineHeight: 30, color: COLORS.textPrimary, letterSpacing: -0.3 },
  heroActions: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.sm, marginTop: SPACING.xs },
  heroBody: { fontFamily: FONTS.regular, fontSize: 13, lineHeight: 19, color: COLORS.textPrimary },
  stats: { flexDirection: 'row', gap: SPACING.sm, marginBottom: SPACING.xl },
  stat: { flex: 1, backgroundColor: COLORS.surfaceLow, borderRadius: RADIUS.xl, borderWidth: 1, borderColor: COLORS.surfaceBorder, padding: SPACING.md, gap: 4 },
  statIcon: { width: 40, height: 40, borderRadius: RADIUS.md, backgroundColor: COLORS.surfaceHighest, alignItems: 'center', justifyContent: 'center', marginBottom: 4 },
  statValue: { fontFamily: FONTS.bold, fontSize: 26, color: COLORS.textPrimary },
  statLabel: { fontFamily: FONTS.medium, fontSize: 11, color: COLORS.textPrimary },
  sectionHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: SPACING.md },
  sectionTitle: { fontFamily: FONTS.semibold, fontSize: 17, color: COLORS.textPrimary },
  seeAll: { flexDirection: 'row', alignItems: 'center', gap: 4 },
});
