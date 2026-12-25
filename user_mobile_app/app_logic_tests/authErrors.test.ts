// Unit tests for app_logic/authErrors.ts: error messages, password strength and email check.
// Run with `npm test`; nothing here touches the network or the real database.
import { describe, expect, it } from '@jest/globals';
import {
  evaluatePasswordStrength,
  isValidEmail,
  mapAuthError,
} from '@/app_logic/authErrors';

describe('authErrors validation & mapping', () => {
  describe('evaluatePasswordStrength', () => {
    it('classifies short passwords as Weak', () => {
      const res = evaluatePasswordStrength('Aa1!');
      expect(res.hasMinLength).toBe(false);
      expect(res.label).toBe('Weak');
    });

    it('identifies Fair passwords', () => {
      const res = evaluatePasswordStrength('password123');
      expect(res.hasMinLength).toBe(true);
      expect(res.label).toBe('Fair');
    });

    it('identifies Good passwords', () => {
      const res = evaluatePasswordStrength('Password123');
      expect(res.hasMinLength).toBe(true);
      expect(res.hasUpper).toBe(true);
      expect(res.hasLower).toBe(true);
      expect(res.hasNumber).toBe(true);
      expect(res.label).toBe('Good');
    });

    it('identifies Strong passwords', () => {
      const res = evaluatePasswordStrength('User#2026!');
      expect(res.hasMinLength).toBe(true);
      expect(res.hasSpecial).toBe(true);
      expect(res.label).toBe('Strong');
    });
  });

  describe('isValidEmail', () => {
    it('accepts valid email addresses', () => {
      expect(isValidEmail('user@example.org')).toBe(true);
      expect(isValidEmail('user.name+tag@sub.domain.edu')).toBe(true);
    });

    it('rejects invalid email formats', () => {
      expect(isValidEmail('invalid')).toBe(false);
      expect(isValidEmail('user@')).toBe(false);
      expect(isValidEmail('@hospital.org')).toBe(false);
      expect(isValidEmail('')).toBe(false);
    });
  });

  describe('mapAuthError', () => {
    it('maps invalid credentials error', () => {
      const msg = mapAuthError({ message: 'Invalid login credentials' });
      expect(msg).toContain('Incorrect email or password');
    });

    it('maps unconfirmed email error', () => {
      const msg = mapAuthError({ message: 'Email not confirmed' });
      expect(msg).toContain('Your email has not been verified yet');
    });

    it('maps rate limits', () => {
      const msg = mapAuthError({ message: 'over_email_send_rate_limit' });
      expect(msg).toContain('Too many attempts');
    });

    it('maps network errors', () => {
      const msg = mapAuthError({ message: 'Network request failed' });
      expect(msg).toContain('No internet connection');
    });

    it('maps Postgres RLS 42501 specifically as permission denied', () => {
      const msg = mapAuthError({ code: '42501', message: 'violates row-level security policy' });
      expect(msg).toContain('Permission denied');
    });

    it('maps unsupported or unenabled OAuth provider to friendly message', () => {
      const msg = mapAuthError({ message: 'Unsupported provider: provider is not enabled' });
      expect(msg).toContain('Google sign-in is not enabled in your Supabase project settings.');
    });

    it('maps user cancellation', () => {
      const msg = mapAuthError({ message: 'User cancelled flow' });
      expect(msg).toBe('Sign-in was cancelled.');
    });
  });
});

// Test report item 3: the strength rule shown on sign-up is enforced before Supabase is called.
import { passwordProblem } from '@/app_logic/authErrors';
describe('passwordProblem', () => {
  it('refuses the weak example from the test report', () => {
    expect(passwordProblem('abcdefgh')).toMatch(/uppercase/);
  });
  it('refuses short, no-number and no-case passwords', () => {
    expect(passwordProblem('Ab1')).toMatch(/8 characters/);
    expect(passwordProblem('Abcdefgh')).not.toBeNull();
    expect(passwordProblem('ABCDEFG1')).not.toBeNull();
    expect(passwordProblem('abcdefg1')).not.toBeNull();
  });
  it('accepts a password that meets the rule', () => {
    expect(passwordProblem('Abcdefg1')).toBeNull();
    expect(passwordProblem('Wrist-Scan-2026')).toBeNull();
  });
});

// Test report item 9 (and the one-letter name on sign-up): a full name is required.
import { fullNameProblem } from '@/app_logic/authErrors';
describe('fullNameProblem', () => {
  it('refuses empty, blank and one-letter names', () => {
    expect(fullNameProblem('')).not.toBeNull();
    expect(fullNameProblem('   ')).not.toBeNull();
    expect(fullNameProblem(null)).not.toBeNull();
    expect(fullNameProblem('A')).toMatch(/initial/);
  });
  it('accepts a real name', () => {
    expect(fullNameProblem('Amaan')).toBeNull();
    expect(fullNameProblem('  Jane Smith ')).toBeNull();
  });
});

// Test report polish list: Supabase's raw error text is never shown.
describe('mapAuthError fallbacks', () => {
  it('turns the invalid-address error into a plain message', () => {
    expect(mapAuthError({ message: 'Email address "test@example.com" is invalid' })).toMatch(/cannot be used/);
  });
  it('never shows an unknown raw message', () => {
    expect(mapAuthError({ message: 'pq: something internal' })).toBe('Something went wrong. Please try again.');
  });
});

describe('mapAuthError for Supabase password and sign-up settings', () => {
  it("maps Supabase's character-class password rule", () => {
    expect(mapAuthError({ message: 'Password should contain at least one character of each: abc, ABC, 123', code: 'weak_password' })).toMatch(/uppercase/);
  });
  it('maps a reused password on reset', () => {
    expect(mapAuthError({ message: 'New password should be different from the old password.', code: 'same_password' })).toMatch(/not used/);
  });
  it('maps sign-up being switched off', () => {
    expect(mapAuthError({ message: 'Signups not allowed for this instance', code: 'signup_disabled' })).toMatch(/cannot be created/);
  });
});
