/**
 * Welcome screen: the first screen a signed-out user sees when the app starts.
 *
 * FLOW: "Get Started" -> sign-up.tsx (create an account);
 *       "Already registered? Sign in" -> sign-in.tsx.
 * It loads nothing and changes nothing; signing out still lands on sign-in.
 */
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Link, useRouter } from 'expo-router';
import { COLORS, FONTS, LAYOUT, RADIUS, SPACING } from '@/design_theme/theme';
import { Button, Screen, styles as ui } from '@/ui_components/ui';
import { BrandMark } from '@/ui_components/BrandMark';

export default function Welcome() {
  const router = useRouter();
  return (
    <Screen edges={['top', 'bottom', 'left', 'right']} contentStyle={styles.content}>
      <View style={styles.card}>
        <BrandMark size={220} />
        <Text style={styles.title} accessibilityRole="header">PediaFracture AI</Text>
        <Text style={styles.tagline}>Wrist X-ray · AI-assisted analysis</Text>
        <Text style={styles.body}>AI-assisted fracture detection and bone age estimation for pediatric wrists.</Text>
        <View style={styles.actions}>
          <Button title="Get Started" onPress={() => router.push('/sign-up')} arrow />
          <View style={styles.footer}>
            <Text style={ui.footerLead}>Already registered?</Text>
            <Link href="/sign-in" asChild>
              <Pressable hitSlop={8} accessibilityRole="link"><Text style={ui.link}>Sign in</Text></Pressable>
            </Link>
          </View>
        </View>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: { justifyContent: 'center', maxWidth: LAYOUT.maxFormWidth, paddingVertical: SPACING.xl },
  card: {
    backgroundColor: COLORS.surfaceLow, borderRadius: RADIUS.xxl + 4, borderWidth: 1, borderColor: COLORS.surfaceBorder,
    paddingHorizontal: SPACING.xl, paddingTop: SPACING.xxl, paddingBottom: SPACING.xxl, alignItems: 'center',
  },
  title: { fontFamily: FONTS.bold, fontSize: 32, color: COLORS.textPrimary, marginTop: SPACING.xxl, textAlign: 'center', letterSpacing: -0.4 },
  tagline: { fontFamily: FONTS.regular, fontSize: 15, color: COLORS.textSecondary, marginTop: SPACING.sm, textAlign: 'center' },
  body: { fontFamily: FONTS.regular, fontSize: 15, lineHeight: 23, color: COLORS.textPrimary, textAlign: 'center', marginTop: SPACING.xxl },
  actions: { alignSelf: 'stretch', marginTop: SPACING.huge, gap: SPACING.xl },
  footer: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 6, flexWrap: 'wrap' },
});
