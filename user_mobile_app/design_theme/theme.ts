/**
 * Design tokens: every colour, spacing step, corner radius and font used by the
 * app. Imported by ui_components/ and the screens in app/, so a change here
 * changes the look of the whole app.
 *
 * The values come from the Dec 25 design files: a dark night-blue to warm-grey
 * background with soft circles behind frosted "glass" cards, a blue pill for the
 * main action and outlined pastel status pills.
 */
import { TextStyle } from 'react-native';

export const COLORS = {
  // Canvas: the background runs from night blue at the top to warm grey at the bottom.
  background: '#1B1F25',
  backgroundTop: '#010C1A',
  backgroundBottom: '#353433',

  // Glass surfaces: warm grey at low opacity, so the circles behind show through.
  surfaceLowest: 'rgba(1, 12, 26, 0.30)', // input wells
  surfaceLow: 'rgba(134, 125, 119, 0.20)', // cards, rows
  surface: 'rgba(134, 125, 119, 0.30)', // pressed card
  surfaceHigh: 'rgba(134, 125, 119, 0.32)',
  surfaceHighest: 'rgba(134, 125, 119, 0.42)',
  surfaceSolid: '#353433', // X-ray thumbnail tiles
  tabBar: '#2F2E2D', // floating tab bar (solid, so it reads over any content)
  imageWell: 'rgba(1, 12, 26, 0.85)', // behind an X-ray
  surfaceBorder: 'rgba(255, 255, 255, 0.26)', // glass edge
  surfaceBorderHigh: 'rgba(255, 255, 255, 0.40)',
  surfaceBorderSubtle: 'rgba(255, 255, 255, 0.10)',

  // Brand accents
  primary: '#0272EA', // main button
  primaryDeep: '#015BC0',
  primaryBright: '#98CCFF', // links, accent icons, spinners
  primaryContainer: '#01397C', // selected tab, selected option
  onPrimaryContainer: '#FFFFFF',
  primaryMutedBg: 'rgba(2, 114, 234, 0.24)',
  primaryMutedBorder: 'rgba(152, 204, 255, 0.50)',

  // Focus ring (WCAG 2.2 AA visible focus)
  focusRing: '#98CCFF',

  // Text
  textPrimary: '#FFFFFF',
  textSecondary: '#CDC6C1', // warm grey subtext (>7:1 on the canvas)
  textMuted: '#A9A29D', // placeholders and tertiary text (≥4.5:1 on cards)
  outline: '#595452',

  // Status pills: pastel text and outline on a tint of the same colour.
  status: {
    fracture: {
      text: '#FF8A80',
      primary: '#FF8A80',
      bg: 'rgba(255, 138, 128, 0.18)',
      border: '#FF8A80',
    },
    intact: {
      text: '#7FE0B5',
      primary: '#7FE0B5',
      bg: 'rgba(127, 224, 181, 0.18)',
      border: '#7FE0B5',
    },
    lowConfidence: {
      text: '#FFD08A',
      primary: '#FFD08A',
      bg: 'rgba(255, 208, 138, 0.16)',
      border: '#FFD08A',
    },
    info: {
      text: '#98CCFF',
      primary: '#0272EA',
      bg: 'rgba(2, 114, 234, 0.20)',
      border: '#98CCFF',
    },
    neutral: {
      text: '#D5CDC8',
      primary: '#D5CDC8',
      bg: 'rgba(213, 205, 200, 0.18)',
      border: '#D5CDC8',
    },
  },
};

/** The soft circles drawn behind every screen (ui_components/Backdrop.tsx). */
export const BLOBS = {
  blue: 'rgba(1, 57, 124, 0.60)',
  greyDark: 'rgba(89, 84, 82, 0.65)',
  greyLight: 'rgba(134, 125, 119, 0.55)',
};

export const SPACING = {
  xxs: 2,
  xs: 4,
  sm: 8,
  md: 12, // 8-pt aligned
  base: 16, // Standard spacing unit
  lg: 20,
  xl: 24,
  xxl: 32,
  xxxl: 40,
  huge: 48,
};

export const RADIUS = {
  xs: 4,
  sm: 6,
  md: 10,
  lg: 14, // inputs, option rows
  xl: 20, // list rows, small cards
  xxl: 28, // large glass cards
  full: 9999, // buttons and pills
};

// Inter. Custom fonts need one family per weight
export const FONTS = {
  regular: 'Inter_400Regular',
  medium: 'Inter_500Medium',
  semibold: 'Inter_600SemiBold',
  bold: 'Inter_700Bold',
} as const;

// Enforce tabular figures across all diagnostic numbers to eliminate jitter
export const TABULAR_NUMBERS: TextStyle = {
  fontVariant: ['tabular-nums'],
};

// Layout presets (Max content width for tablet / desktop web)
export const LAYOUT = {
  maxContentWidth: 640,
  maxFormWidth: 480,
  headerHeight: 56,
  minTouchTarget: 48, // WCAG 2.2 AA compliant touch target minimum
  buttonHeight: 54, // main pill buttons
  tabBarSpace: 96, // room left at the bottom of tab screens for the floating tab bar
};
