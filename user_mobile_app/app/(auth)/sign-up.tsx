/**
 * Sign-up screen.
 *
 * FLOW: name, organisation, email, password -> useAuth().signUp() (AuthContext ->
 * Supabase creates the account and emails a verification link) -> /verify-email.
 * The password strength bar comes from app_logic/authErrors.ts evaluatePasswordStrength().
 */
import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { Link, useRouter } from 'expo-router';
import { AuthShell } from '@/ui_components/AuthShell';
import { Banner, Button, TextField, styles as ui } from '@/ui_components/ui';
import { COLORS } from '@/design_theme/theme';
import { useAuth } from '@/auth_session/AuthContext';
import { PASSWORD_RULE_TEXT, evaluatePasswordStrength, passwordProblem } from '@/app_logic/authErrors';

export default function SignUp() {
  const router = useRouter();
  const { signUp } = useAuth();
  const [fullName, setFullName] = useState('');
  const [organisation, setOrganisation] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Live password strength (score 1-4) and the colour of the bar that shows it.
  const strength = evaluatePasswordStrength(password);
  const meterColor = strength.score >= 4 ? COLORS.status.intact.primary : strength.score === 3 ? COLORS.primaryBright : strength.score === 2 ? COLORS.status.lowConfidence.primary : COLORS.status.fracture.primary;

  // Create the account; show the error, or move on to the "check your inbox" screen.
  const submit = async () => {
    if (busy) return;
    if (password !== confirm) {
      setError('The two passwords do not match.');
      return;
    }
    setBusy(true);
    setError(null);
    const res = await signUp({ email, password, fullName, organisation });
    setBusy(false);
    if (!res.ok) {
      setError(res.error);
      return;
    }
    if (res.needsVerification) {
      router.replace({ pathname: '/verify-email', params: { email: email.trim().toLowerCase() } });
    }
    // Otherwise a session exists and AuthGate opens the app.
  };

  return (
    <AuthShell
      title="Create your account"
      subtitle="Create a user account for the PediaFracture app"
      onBack={() => (router.canGoBack() ? router.back() : router.replace('/welcome'))}
      footer={
        <>
          <Text style={ui.footerLead}>Already registered?</Text>
          <Link href="/sign-in" asChild>
            <Pressable hitSlop={8} accessibilityRole="link"><Text style={ui.link}>Sign in</Text></Pressable>
          </Link>
        </>
      }>
      {error ? <Banner kind="error" message={error} onDismiss={() => setError(null)} /> : null}
      <TextField label="Full name" icon="person-outline" placeholder="Your full name" autoComplete="name" textContentType="name" value={fullName} onChangeText={setFullName} />
      <TextField label="Organisation (optional)" icon="business-outline" placeholder="e.g. City Hospital" value={organisation} onChangeText={setOrganisation} />
      <TextField label="Email" icon="mail-outline" placeholder="you@example.com" keyboardType="email-address" autoCapitalize="none" autoCorrect={false} autoComplete="email" textContentType="emailAddress" value={email} onChangeText={setEmail} />
      <TextField
        label="Password"
        icon="lock-closed-outline"
        placeholder="8+ characters, Aa and 1"
        password
        autoComplete="new-password"
        textContentType="newPassword"
        value={password}
        onChangeText={setPassword}
        hint={password ? (passwordProblem(password) ? `Strength: ${strength.label}. ${PASSWORD_RULE_TEXT}` : `Strength: ${strength.label}`) : PASSWORD_RULE_TEXT}
      />
      {password ? (
        <View style={{ height: 4, borderRadius: 2, backgroundColor: COLORS.surfaceHighest, marginTop: -8, marginBottom: 16, overflow: 'hidden' }}>
          <View style={{ width: `${(strength.score / 4) * 100}%`, height: '100%', backgroundColor: meterColor }} />
        </View>
      ) : null}
      <TextField
        label="Confirm password"
        icon="lock-closed-outline"
        placeholder="Type the password again"
        password
        autoComplete="new-password"
        textContentType="newPassword"
        value={confirm}
        onChangeText={setConfirm}
      />
      <Button title="Create account" onPress={submit} loading={busy} arrow />
    </AuthShell>
  );
}
