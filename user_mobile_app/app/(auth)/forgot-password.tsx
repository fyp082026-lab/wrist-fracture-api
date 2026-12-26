/**
 * Forgot-password screen.
 *
 * FLOW: email -> useAuth().sendPasswordReset() (AuthContext -> Supabase emails a
 * link) -> the link opens app/reset-password.tsx, where the new password is set.
 */
import { useEffect, useState } from 'react';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { AuthShell } from '@/ui_components/AuthShell';
import { Banner, Button, TextField } from '@/ui_components/ui';
import { useAuth } from '@/auth_session/AuthContext';

export default function ForgotPassword() {
  const router = useRouter();
  const { sendPasswordReset } = useAuth();
  const params = useLocalSearchParams<{ email?: string }>();
  const [email, setEmail] = useState(params.email ?? '');
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [sentAt, setSentAt] = useState<string | null>(null);
  const [cooldown, setCooldown] = useState(0);
  // Count down the 60 s wait between emails, so "Send again" can't be tapped repeatedly.
  useEffect(() => {
    if (cooldown <= 0) return;
    const t = setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);
  const [error, setError] = useState<string | null>(null);

  // Request the reset email; show a confirmation or the error.
  const submit = async () => {
    setBusy(true);
    setError(null);
    const res = await sendPasswordReset(email);
    setBusy(false);
    if (res.ok) {
      setSent(true);
      setSentAt(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }));
      setCooldown(60);
    }
    else setError(res.error);
  };

  return (
    <AuthShell title="Reset your password" subtitle="We'll email you a secure reset link">
      {sent ? (
        <Banner kind="success" message={`If an account exists for that email, a reset link is on its way (sent ${sentAt ?? 'just now'}). Open it on this phone.`} />
      ) : null}
      {error ? <Banner kind="error" message={error} onDismiss={() => setError(null)} /> : null}
      <TextField
        label="Email"
        icon="mail-outline"
        placeholder="you@example.com"
        keyboardType="email-address"
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="email"
        value={email}
        onChangeText={setEmail}
        onSubmitEditing={submit}
      />
      <Button
        title={cooldown > 0 ? `Send again in ${cooldown}s` : sent ? 'Send again' : 'Send reset link'}
        arrow={cooldown <= 0}
        onPress={submit}
        loading={busy}
        disabled={cooldown > 0}
        style={{ marginBottom: 12 }}
      />
      <Button title="Back to sign in" variant="ghost" onPress={() => router.replace('/sign-in')} />
    </AuthShell>
  );
}
