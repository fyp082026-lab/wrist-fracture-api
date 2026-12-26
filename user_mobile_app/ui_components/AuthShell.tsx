import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { COLORS, FONTS, LAYOUT, SPACING } from '@/design_theme/theme';
import { BackButton, Screen, styles as ui } from '@/ui_components/ui';
import { BrandMark } from '@/ui_components/BrandMark';

/**
 * Shared frame for the signed-out screens, in the three layouts of the design:
 *  - default: illustration, big centred title, subtitle, then the form in a glass card
 *    (sign-in, forgot-password, reset-password);
 *  - `onBack`: a round back button with the title beside it, no illustration (sign-up);
 *  - `icon`: title, subtitle and form all inside one glass card under a white icon
 *    circle (verify-email, "Check your inbox").
 * The footer (e.g. "New user? Create an account") sits under the card.
 */
export function AuthShell({
  title,
  subtitle,
  children,
  footer,
  onBack,
  icon,
}: {
  title: string;
  subtitle: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
  onBack?: () => void;
  icon?: keyof typeof Ionicons.glyphMap;
}) {
  return (
    <Screen edges={['top', 'bottom', 'left', 'right']} contentStyle={styles.content}>
      {icon ? (
        <View style={[ui.card, styles.form, styles.iconCard]}>
          <View style={styles.iconCircle}>
            <Ionicons name={icon} size={38} color={COLORS.primaryContainer} />
          </View>
          <Text style={styles.title} accessibilityRole="header">{title}</Text>
          <Text style={[styles.subtitle, { marginBottom: SPACING.xl }]}>{subtitle}</Text>
          <View style={{ alignSelf: 'stretch' }}>{children}</View>
        </View>
      ) : (
        <>
          {onBack ? (
            <View style={styles.backRow}>
              <BackButton onPress={onBack} />
              <Text style={styles.backTitle} accessibilityRole="header" numberOfLines={1}>{title}</Text>
              <View style={{ width: 46 }} />
            </View>
          ) : (
            <>
              <BrandMark size={84} />
              <Text style={[styles.title, { marginTop: SPACING.md }]} accessibilityRole="header">{title}</Text>
            </>
          )}
          <Text style={[styles.subtitle, { marginBottom: SPACING.xl }]}>{subtitle}</Text>
          <View style={[ui.card, styles.form]}>{children}</View>
        </>
      )}
      {footer ? <View style={styles.footer}>{footer}</View> : null}
      <Text style={[ui.disclaimer, { marginTop: SPACING.xxl }]}>
        Users sign in here · Administrators use the admin website
      </Text>
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: { justifyContent: 'center', maxWidth: LAYOUT.maxFormWidth, paddingTop: SPACING.xl },
  title: { fontFamily: FONTS.bold, fontSize: 30, color: COLORS.textPrimary, textAlign: 'center', letterSpacing: -0.4 },
  subtitle: { fontFamily: FONTS.regular, fontSize: 14, color: COLORS.textSecondary, textAlign: 'center', marginTop: SPACING.xs },
  backRow: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm, marginBottom: SPACING.lg },
  backTitle: { flex: 1, fontFamily: FONTS.bold, fontSize: 20, color: COLORS.textPrimary, textAlign: 'center' },
  form: { padding: SPACING.lg },
  iconCard: { alignItems: 'center', paddingTop: SPACING.xxl, paddingBottom: SPACING.xl },
  iconCircle: {
    width: 96, height: 96, borderRadius: 48, backgroundColor: '#F2EEEB', alignItems: 'center', justifyContent: 'center',
    marginBottom: SPACING.xl,
  },
  footer: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 6, marginTop: SPACING.xl, flexWrap: 'wrap' },
});
