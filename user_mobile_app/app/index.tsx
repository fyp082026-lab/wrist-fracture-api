/**
 * Start route ("/"). While the saved session is read it shows the splash design
 * (illustration and app name), then redirects: signed in -> /home,
 * signed out -> /welcome.
 */
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { Redirect } from 'expo-router';
import { Screen } from '@/ui_components/ui';
import { BrandMark } from '@/ui_components/BrandMark';
import { COLORS, FONTS, SPACING } from '@/design_theme/theme';
import { useAuth } from '@/auth_session/AuthContext';

export default function Index() {
  const { session, role, initializing } = useAuth();
  if (initializing || (session && !role)) {
    return (
      <Screen scroll={false} edges={['top', 'bottom', 'left', 'right']} contentStyle={styles.center}>
        <View style={styles.center} accessibilityLabel="PediaFracture AI is loading">
          <BrandMark size={240} />
          <Text style={styles.name}>Pedia Fracture AI</Text>
          <ActivityIndicator color={COLORS.primaryBright} style={{ marginTop: SPACING.xl }} />
        </View>
      </Screen>
    );
  }
  return <Redirect href={session ? '/home' : '/welcome'} />;
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  name: { fontFamily: FONTS.bold, fontSize: 32, color: COLORS.textPrimary, marginTop: SPACING.xl, letterSpacing: -0.4 },
});
