/**
 * The app's shared building blocks (Screen, Header, Button, TextField, Banner,
 * Card, chips ...). Every screen in app/ is built from these, so the look stays
 * the same everywhere. Colours and sizes come from design_theme/theme.ts.
 * They only display what a screen passes in; they never load data themselves.
 */
import React, { forwardRef, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  type TextInputProps,
  View,
  type ViewStyle,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { COLORS, FONTS, LAYOUT, RADIUS, SPACING, TABULAR_NUMBERS } from '@/design_theme/theme';
import { type DisplayStatus, deriveFindingStatus } from '@/app_logic/contract';
import { Backdrop } from '@/ui_components/Backdrop';

type IconName = keyof typeof Ionicons.glyphMap;

// ─── Screen ──────────────────────────────────────────────────────────────────

/** Page frame: design background, safe area, optional scrolling and pull-to-refresh. Wraps every screen. */
export function Screen({
  children,
  scroll = true,
  refreshing,
  onRefresh,
  edges = ['top', 'left', 'right'],
  contentStyle,
  scrollRef,
  tabs,
}: {
  children: React.ReactNode;
  /** Lets a screen scroll itself, e.g. back to an error banner at the top. */
  scrollRef?: React.Ref<ScrollView>;
  scroll?: boolean;
  refreshing?: boolean;
  onRefresh?: () => void;
  edges?: ('top' | 'bottom' | 'left' | 'right')[];
  contentStyle?: ViewStyle;
  /** A tab screen: leaves room at the bottom for the floating tab bar. */
  tabs?: boolean;
}) {
  const insets = useSafeAreaInsets();
  const tabSpace: ViewStyle | undefined = tabs ? { paddingBottom: LAYOUT.tabBarSpace + insets.bottom } : undefined;
  const body = <View style={[styles.content, tabSpace, contentStyle]}>{children}</View>;
  return (
    <View style={styles.root}>
      <Backdrop />
      <SafeAreaView style={styles.safe} edges={edges}>
        <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          {scroll ? (
            <ScrollView
              ref={scrollRef}
              contentContainerStyle={styles.scrollContent}
              keyboardShouldPersistTaps="handled"
              refreshControl={
                onRefresh ? (
                  <RefreshControl refreshing={Boolean(refreshing)} onRefresh={onRefresh} tintColor={COLORS.primaryBright} colors={[COLORS.primary]} />
                ) : undefined
              }>
              {body}
            </ScrollView>
          ) : (
            body
          )}
        </KeyboardAvoidingView>
      </SafeAreaView>
    </View>
  );
}

/** Round glass back button with an arrow, as in the design's headers. */
export function BackButton({ onPress, label = 'Go back' }: { onPress: () => void; label?: string }) {
  return (
    <Pressable
      onPress={onPress}
      hitSlop={8}
      style={({ pressed }) => [styles.backBtn, pressed && { backgroundColor: COLORS.surface }]}
      accessibilityRole="button"
      accessibilityLabel={label}>
      <Ionicons name="arrow-back" size={20} color={COLORS.textPrimary} />
    </Pressable>
  );
}

/**
 * Page title. With a back button the title and subtitle are centred between the
 * button and the right slot (scan screens); without one it is a large left-aligned
 * title (tab screens).
 */
export function Header({ title, subtitle, onBack, right }: { title: string; subtitle?: string; onBack?: () => void; right?: React.ReactNode }) {
  if (onBack) {
    return (
      <View style={styles.headerCentered}>
        <View style={styles.headerSide}>
          <BackButton onPress={onBack} />
        </View>
        <View style={styles.headerMiddle}>
          <Text style={styles.headerTitle} accessibilityRole="header" numberOfLines={1}>{title}</Text>
          {subtitle ? <Text style={styles.headerSubtitle} numberOfLines={1}>{subtitle}</Text> : null}
        </View>
        <View style={[styles.headerSide, { alignItems: 'flex-end' }]}>{right}</View>
      </View>
    );
  }
  return (
    <View style={styles.header}>
      <View style={styles.flex}>
        <Text style={styles.h1} accessibilityRole="header">{title}</Text>
        {subtitle ? <Text style={styles.subtitle}>{subtitle}</Text> : null}
      </View>
      {right}
    </View>
  );
}

// ─── Button ──────────────────────────────────────────────────────────────────

/**
 * The app's pill button, with a loading spinner.
 * primary: solid blue (the screen's main action); secondary: glass with an outline;
 * ghost: text only; danger: red tint. `arrow` adds the design's trailing arrow,
 * `align="start"` left-aligns the icon and text (list-style actions on Profile).
 */
export function Button({
  title,
  onPress,
  variant = 'primary',
  loading,
  disabled,
  icon,
  arrow,
  align = 'center',
  size = 'large',
  style,
}: {
  title: string;
  onPress: () => void;
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
  loading?: boolean;
  disabled?: boolean;
  icon?: IconName;
  arrow?: boolean;
  align?: 'center' | 'start';
  size?: 'large' | 'small';
  style?: ViewStyle;
}) {
  const inactive = disabled || loading;
  const color =
    variant === 'primary' ? '#FFFFFF'
      : variant === 'danger' ? COLORS.status.fracture.text
        : variant === 'ghost' ? COLORS.primaryBright
          : COLORS.textPrimary;
  return (
    <Pressable
      onPress={onPress}
      disabled={inactive}
      accessibilityRole="button"
      // An explicit label stops TalkBack from reading the icon glyph first (", Home"), and busy is
      // sent only while loading so it never sticks (test report polish list).
      accessibilityLabel={title}
      accessibilityState={loading ? { disabled: true, busy: true } : { disabled: Boolean(inactive) }}
      style={({ pressed }) => [
        styles.btn,
        size === 'small' && styles.btnSmall,
        variant === 'primary' && styles.btnPrimary,
        variant === 'secondary' && styles.btnSecondary,
        variant === 'danger' && styles.btnDanger,
        align === 'start' && { justifyContent: 'flex-start' },
        pressed && !inactive && (variant === 'primary' ? { backgroundColor: COLORS.primaryDeep } : { opacity: 0.8 }),
        inactive && { opacity: 0.55 },
        style,
      ]}>
      {loading ? (
        <ActivityIndicator color={color} />
      ) : (
        <>
          {icon ? <Ionicons name={icon} size={size === 'small' ? 16 : 20} color={color} /> : null}
          <Text style={[styles.btnText, size === 'small' && styles.btnTextSmall, { color }]}>{title}</Text>
          {arrow ? <Ionicons name="arrow-forward" size={20} color={color} style={styles.btnArrow} /> : null}
        </>
      )}
    </Pressable>
  );
}

// ─── TextField ───────────────────────────────────────────────────────────────

/** Labelled text input, with optional icon, hint, error text and show/hide password. */
export const TextField = forwardRef<TextInput, TextInputProps & { label: string; icon?: IconName; error?: string | null; hint?: string; password?: boolean; hideLabel?: boolean }>(
  function TextField({ label, icon, error, hint, password, hideLabel, style, ...rest }, ref) {
    const [focused, setFocused] = useState(false);
    const [hidden, setHidden] = useState(true);
    return (
      <View style={styles.field}>
        {hideLabel ? null : <Text style={styles.label}>{label}</Text>}
        <View style={[styles.inputWrap, focused && styles.inputFocused, error ? styles.inputError : null]}>
          {icon ? <Ionicons name={icon} size={20} color={COLORS.textSecondary} style={{ marginLeft: SPACING.base }} /> : null}
          <TextInput
            ref={ref}
            placeholderTextColor={COLORS.textMuted}
            selectionColor={COLORS.primaryBright}
            secureTextEntry={password ? hidden : undefined}
            autoCapitalize={password ? 'none' : rest.autoCapitalize}
            autoCorrect={password ? false : rest.autoCorrect}
            {...rest}
            onFocus={(e) => { setFocused(true); rest.onFocus?.(e); }}
            onBlur={(e) => { setFocused(false); rest.onBlur?.(e); }}
            style={[styles.input, style]}
            accessibilityLabel={label}
          />
          {password ? (
            <Pressable onPress={() => setHidden((h) => !h)} hitSlop={10} style={{ paddingHorizontal: SPACING.base }} accessibilityRole="button" accessibilityLabel={hidden ? 'Show password' : 'Hide password'}>
              <Ionicons name={hidden ? 'eye-outline' : 'eye-off-outline'} size={20} color={COLORS.textSecondary} />
            </Pressable>
          ) : null}
        </View>
        {error ? <Text style={styles.errorText}>{error}</Text> : hint ? <Text style={styles.hint}>{hint}</Text> : null}
      </View>
    );
  }
);

// ─── Banner / Card / misc ───────────────────────────────────────────────────

// Colour and icon for each kind of banner.
const BANNER = {
  error: { ...COLORS.status.fracture, icon: 'alert-circle-outline' as IconName },
  warning: { ...COLORS.status.lowConfidence, icon: 'warning-outline' as IconName },
  success: { ...COLORS.status.intact, icon: 'checkmark-circle-outline' as IconName },
  info: { ...COLORS.status.info, icon: 'information-circle-outline' as IconName },
};

/** Message strip for errors, warnings, info and success. Screens pass in the text to show. */
export function Banner({ kind, message, onDismiss }: { kind: keyof typeof BANNER; message: string; onDismiss?: () => void }) {
  const b = BANNER[kind];
  return (
    <View style={[styles.banner, { backgroundColor: b.bg, borderColor: b.border }]} accessibilityRole="alert">
      <Ionicons name={b.icon} size={18} color={b.text} />
      <Text style={[styles.bannerText, { color: b.text }]}>{message}</Text>
      {onDismiss ? (
        <Pressable onPress={onDismiss} hitSlop={10} accessibilityRole="button" accessibilityLabel="Dismiss">
          <Ionicons name="close" size={16} color={b.text} />
        </Pressable>
      ) : null}
    </View>
  );
}

/** Frosted glass panel that groups related content. */
export function Card({ children, style }: { children: React.ReactNode; style?: ViewStyle }) {
  return <View style={[styles.card, style]}>{children}</View>;
}

/** Small uppercase caption above a card's content, e.g. "BONE AGE · EFFICIENTNET-B3". */
export function Eyebrow({ children }: { children: React.ReactNode }) {
  return <Text style={styles.eyebrow}>{children}</Text>;
}

/** One "label: value" line, used in the result cards. */
export function Row({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <View style={styles.row}>
      <Text style={styles.rowLabel}>{label}</Text>
      {typeof value === 'string' ? <Text style={[styles.rowValue, TABULAR_NUMBERS]}>{value}</Text> : value}
    </View>
  );
}

/** Spinner with an optional text, shown while data is loading. */
export function Loading({ label }: { label?: string }) {
  return (
    <View style={styles.center}>
      <ActivityIndicator size="large" color={COLORS.primaryBright} />
      {label ? <Text style={styles.subtitle}>{label}</Text> : null}
    </View>
  );
}

/** Friendly placeholder for an empty list or a missing page. */
export function EmptyState({ icon, title, body, action }: { icon: IconName; title: string; body: string; action?: React.ReactNode }) {
  return (
    <View style={styles.empty}>
      <View style={styles.emptyIcon}><Ionicons name={icon} size={28} color={COLORS.primaryContainer} /></View>
      <Text style={styles.h2}>{title}</Text>
      <Text style={[styles.subtitle, { textAlign: 'center' }]}>{body}</Text>
      {action}
    </View>
  );
}

// ─── Chips (outlined pastel pills, the text always says what the colour means) ──

type Tone = keyof typeof COLORS.status;

/** Small outlined pill. Base of StatusChip and FindingChip. The icon is optional. */
export function Chip({ label, icon, tone }: { label: string; icon?: IconName; tone: Tone }) {
  const c = COLORS.status[tone];
  return (
    <View style={[styles.chip, { backgroundColor: c.bg, borderColor: c.border }]}>
      {icon ? <Ionicons name={icon} size={13} color={c.text} /> : null}
      <Text style={[styles.chipText, { color: c.text }]} numberOfLines={1}>{label}</Text>
    </View>
  );
}

const STATUS: Record<DisplayStatus, { label: string; tone: Tone }> = {
  completed: { label: 'Completed', tone: 'intact' },
  analyzing: { label: 'In progress', tone: 'lowConfidence' },
  uploaded: { label: 'In progress', tone: 'lowConfidence' },
  failed: { label: 'Failed', tone: 'neutral' },
  not_analysed: { label: 'Not analysed', tone: 'neutral' },
};

/** Pill for a scan's status (uploaded / analyzing / completed / failed / not analysed). Used by ScanRow and the result screen. */
export function StatusChip({ status }: { status: DisplayStatus }) {
  return <Chip {...(STATUS[status] ?? STATUS.uploaded)} />;
}

/** The three finding states, worded as AI-assisted suggestions only: never "diagnosis" or "confirmed". */
export function findingLook(fracture: boolean | null, confidence: number | null): { label: string; short: string; tone: Tone } {
  // null: fracture detection was not run for this scan (bone age only).
  if (fracture === null) return { label: 'Fracture check not run', short: 'Not run', tone: 'neutral' };
  const s = deriveFindingStatus(fracture, confidence);
  if (s === 'no_fracture') return { label: 'No fracture suggested', short: 'No fracture', tone: 'intact' };
  if (s === 'low_confidence') return { label: 'Lower confidence, review carefully', short: 'Review carefully', tone: 'lowConfidence' };
  return { label: 'Fracture suggested', short: 'Fracture suggested', tone: 'fracture' };
}

// Input: fracture_detected and confidence of a result. contract.deriveFindingStatus()
// picks one of three states; the chip shows it. `short` uses the list wording ("No fracture").
export function FindingChip({ fracture, confidence, short }: { fracture: boolean | null; confidence: number | null; short?: boolean }) {
  const f = findingLook(fracture, confidence);
  return <Chip label={short ? f.short : f.label} tone={f.tone} />;
}

// Shared text and card styles, imported by screens as `ui`.
export const styles = StyleSheet.create({
  flex: { flex: 1 },
  root: { flex: 1, backgroundColor: COLORS.background },
  safe: { flex: 1, backgroundColor: 'transparent' },
  scrollContent: { flexGrow: 1, alignItems: 'center' },
  content: { flex: 1, width: '100%', maxWidth: LAYOUT.maxContentWidth, paddingHorizontal: SPACING.lg, paddingBottom: SPACING.xxl },
  header: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm, paddingTop: SPACING.lg, paddingBottom: SPACING.lg },
  headerCentered: { flexDirection: 'row', alignItems: 'center', paddingTop: SPACING.md, paddingBottom: SPACING.lg, gap: SPACING.sm },
  headerSide: { width: 48 },
  headerMiddle: { flex: 1, alignItems: 'center' },
  headerTitle: { fontFamily: FONTS.bold, fontSize: 20, color: COLORS.textPrimary, textAlign: 'center' },
  headerSubtitle: { fontFamily: FONTS.regular, fontSize: 12, color: COLORS.textSecondary, marginTop: 2, textAlign: 'center' },
  backBtn: {
    width: 46, height: 46, borderRadius: RADIUS.full, alignItems: 'center', justifyContent: 'center',
    backgroundColor: COLORS.surfaceLow, borderWidth: 1, borderColor: COLORS.surfaceBorder,
  },
  h1: { fontFamily: FONTS.bold, fontSize: 30, color: COLORS.textPrimary, letterSpacing: -0.4 },
  h2: { fontFamily: FONTS.semibold, fontSize: 17, color: COLORS.textPrimary },
  subtitle: { fontFamily: FONTS.regular, fontSize: 14, color: COLORS.textSecondary, marginTop: 2 },
  body: { fontFamily: FONTS.regular, fontSize: 14, color: COLORS.textSecondary, lineHeight: 21 },
  btn: {
    minHeight: LAYOUT.buttonHeight, borderRadius: RADIUS.full, paddingHorizontal: SPACING.xl,
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: SPACING.sm,
  },
  btnSmall: { minHeight: 40, paddingHorizontal: SPACING.lg, alignSelf: 'flex-start' },
  btnPrimary: { backgroundColor: COLORS.primary },
  btnSecondary: { backgroundColor: COLORS.surfaceLow, borderWidth: 1, borderColor: COLORS.surfaceBorder },
  btnDanger: { backgroundColor: COLORS.status.fracture.bg, borderWidth: 1, borderColor: COLORS.status.fracture.border },
  btnText: { fontFamily: FONTS.bold, fontSize: 16 },
  btnTextSmall: { fontFamily: FONTS.semibold, fontSize: 14 },
  // The arrow sits at the right edge while the label stays centred.
  btnArrow: { position: 'absolute', right: SPACING.xl },
  field: { marginBottom: SPACING.base },
  label: { fontFamily: FONTS.semibold, fontSize: 13, color: COLORS.textPrimary, marginBottom: SPACING.sm },
  inputWrap: {
    flexDirection: 'row', alignItems: 'center', backgroundColor: COLORS.surfaceLowest,
    borderRadius: RADIUS.lg, borderWidth: 1, borderColor: COLORS.surfaceBorderHigh, minHeight: 52,
  },
  inputFocused: { borderColor: COLORS.focusRing, borderWidth: 1.5 },
  inputError: { borderColor: COLORS.status.fracture.primary },
  input: { flex: 1, minHeight: 50, paddingHorizontal: SPACING.md, fontFamily: FONTS.regular, fontSize: 15, color: COLORS.textPrimary },
  errorText: { fontFamily: FONTS.medium, fontSize: 12, color: COLORS.status.fracture.text, marginTop: 4 },
  hint: { fontFamily: FONTS.regular, fontSize: 12, color: COLORS.textSecondary, marginTop: 4, lineHeight: 17 },
  banner: { flexDirection: 'row', alignItems: 'flex-start', gap: SPACING.sm, borderWidth: 1, borderRadius: RADIUS.lg, padding: SPACING.md, marginBottom: SPACING.base },
  bannerText: { flex: 1, fontFamily: FONTS.semibold, fontSize: 13, lineHeight: 19 },
  card: { backgroundColor: COLORS.surfaceLow, borderRadius: RADIUS.xxl, borderWidth: 1, borderColor: COLORS.surfaceBorder, padding: SPACING.lg },
  eyebrow: { fontFamily: FONTS.semibold, fontSize: 11, letterSpacing: 0.4, color: COLORS.textSecondary, textTransform: 'uppercase' },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: SPACING.sm, gap: SPACING.md },
  rowLabel: { fontFamily: FONTS.regular, fontSize: 14, color: COLORS.textSecondary },
  rowValue: { fontFamily: FONTS.semibold, fontSize: 14, color: COLORS.textPrimary, flexShrink: 1, textAlign: 'right' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: SPACING.md, paddingVertical: SPACING.huge },
  empty: { alignItems: 'center', gap: SPACING.sm, paddingVertical: SPACING.xxxl, paddingHorizontal: SPACING.lg },
  emptyIcon: { width: 64, height: 64, borderRadius: 32, backgroundColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center', marginBottom: SPACING.sm },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 5, alignSelf: 'flex-start', borderWidth: 1, borderRadius: RADIUS.full, paddingHorizontal: 10, paddingVertical: 4, flexShrink: 1 },
  chipText: { fontFamily: FONTS.semibold, fontSize: 12 },
  link: { fontFamily: FONTS.semibold, fontSize: 14, color: COLORS.primaryBright },
  footerLead: { fontFamily: FONTS.semibold, fontSize: 14, color: COLORS.textPrimary },
  disclaimer: { fontFamily: FONTS.regular, fontSize: 12, color: COLORS.textSecondary, lineHeight: 18, textAlign: 'center' },
});
