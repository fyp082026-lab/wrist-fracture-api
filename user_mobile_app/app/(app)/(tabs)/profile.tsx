/**
 * Profile tab.
 *
 * FLOW: name and organisation come from useAuth().profile -> edits are saved with
 * updateProfile() (AuthContext -> app_logic/account.ts -> Supabase `profiles`).
 * Also: email a password-reset link, and sign out.
 */
import { useState } from 'react';
import { Alert, Platform, StyleSheet, Text, View } from 'react-native';
import { COLORS, FONTS, SPACING } from '@/design_theme/theme';
import { Banner, Button, Card, Header, Screen, TextField, styles as ui } from '@/ui_components/ui';
import { useAuth } from '@/auth_session/AuthContext';
import { initialsFromName } from '@/app_logic/format';
import { deleteAccount } from '@/app_logic/deletion';
import Constants from 'expo-constants';

/** Keyed on the stored values so the form re-initialises when the profile loads. */
export default function Profile() {
  const { profile } = useAuth();
  const [banner, setBanner] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);
  return <ProfileView key={`${profile?.full_name ?? ''}|${profile?.organisation ?? ''}`} banner={banner} setBanner={setBanner} />;
}

/** The actual Profile form (see the key trick in Profile above). */
function ProfileView({ banner, setBanner }: { banner: { kind: 'success' | 'error'; text: string } | null; setBanner: (b: { kind: 'success' | 'error'; text: string } | null) => void }) {
  const { session, profile, updateProfile, sendPasswordReset, signOut } = useAuth();
  const [fullName, setFullName] = useState(profile?.full_name ?? '');
  const [organisation, setOrganisation] = useState(profile?.organisation ?? '');
  const [saving, setSaving] = useState(false);


  const email = session?.user.email ?? '';
  const dirty = fullName !== (profile?.full_name ?? '') || organisation !== (profile?.organisation ?? '');

  // Save the two fields and report the outcome in the banner.
  const save = async () => {
    setSaving(true);
    const res = await updateProfile({ full_name: fullName, organisation });
    setSaving(false);
    setBanner(res.ok ? { kind: 'success', text: 'Profile saved.' } : { kind: 'error', text: res.error });
  };

  // Email a reset link to the signed-in address.
  const resetPassword = async () => {
    const res = await sendPasswordReset(email);
    setBanner(res.ok ? { kind: 'success', text: `Password reset link sent to ${email}.` } : { kind: 'error', text: res.error });
  };

  const [deleting, setDeleting] = useState(false);

  // Deletes the account and all its scans, patients and X-rays on the server, then signs out.
  const doDeleteAccount = async () => {
    setDeleting(true);
    try {
      await deleteAccount();
      await signOut();
    } catch (e) {
      setDeleting(false);
      setBanner({ kind: 'error', text: (e as Error).message });
    }
  };
  const confirmDeleteAccount = () => {
    const text = 'Your account, every scan, patient record and X-ray image will be deleted. This cannot be undone.';
    if (Platform.OS === 'web') {
      if (globalThis.confirm?.(`Delete your account? ${text}`)) doDeleteAccount();
      return;
    }
    Alert.alert('Delete your account?', text, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete account', style: 'destructive', onPress: doDeleteAccount },
    ]);
  };

  // Ask before signing out (the web build has no native alert, so it signs out directly).
  const confirmSignOut = () => {
    if (Platform.OS === 'web') {
      signOut();
      return;
    }
    Alert.alert('Sign out?', 'You will need your password to sign in again.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Sign out', style: 'destructive', onPress: () => signOut() },
    ]);
  };

  return (
    <Screen tabs>
      <Header title="Profile" />
      <Card style={styles.identity}>
        <View style={styles.avatar}><Text style={styles.avatarText}>{initialsFromName(fullName || email)}</Text></View>
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={styles.name} numberOfLines={1}>{fullName || 'Add your name'}</Text>
          <Text style={ui.subtitle} numberOfLines={1}>{organisation || 'Organisation not set'}</Text>
          <Text style={ui.hint} numberOfLines={1}>{email}</Text>
        </View>
      </Card>

      {banner ? <Banner kind={banner.kind} message={banner.text} onDismiss={() => setBanner(null)} /> : null}

      <Text style={styles.section}>Your details</Text>
      <Card style={{ marginBottom: SPACING.xl }}>
        <TextField label="Full name" icon="person-outline" placeholder="Your full name" value={fullName} onChangeText={setFullName} autoComplete="name" />
        <TextField label="Organisation (optional)" icon="business-outline" placeholder="Organisation name" value={organisation} onChangeText={setOrganisation} />
        <Button title="Save changes" onPress={save} loading={saving} disabled={!dirty} style={{ marginTop: SPACING.xs }} />
      </Card>

      <Text style={styles.section}>Password</Text>
      <View style={{ gap: SPACING.md }}>
        <Button title="Email me a password reset link" variant="secondary" icon="key-outline" align="start" onPress={resetPassword} />
        <Button title="Sign out" variant="secondary" icon="log-out-outline" align="start" onPress={confirmSignOut} />
        <Button title="Delete account" variant="danger" icon="trash-outline" align="start" onPress={confirmDeleteAccount} loading={deleting} />
      </View>
      <Text style={[ui.disclaimer, { marginTop: SPACING.xl }]}>AI-assisted finding. Decision support only, not a diagnosis.</Text>
      <Text style={[ui.hint, { textAlign: 'center', marginTop: SPACING.sm }]}>
        PediaFracture AI {Constants.expoConfig?.version ?? ''}
      </Text>
    </Screen>
  );
}

const styles = StyleSheet.create({
  identity: { flexDirection: 'row', alignItems: 'center', gap: SPACING.base, marginBottom: SPACING.xl },
  avatar: { width: 64, height: 64, borderRadius: 32, backgroundColor: '#F2EEEB', alignItems: 'center', justifyContent: 'center' },
  avatarText: { fontFamily: FONTS.bold, fontSize: 20, color: COLORS.backgroundBottom },
  name: { fontFamily: FONTS.bold, fontSize: 19, color: COLORS.textPrimary },
  section: { fontFamily: FONTS.semibold, fontSize: 15, color: COLORS.textPrimary, marginBottom: SPACING.md },
});
