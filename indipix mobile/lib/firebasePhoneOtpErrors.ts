/**
 * Firebase / Identity Toolkit phone OTP often returns opaque "internal" errors.
 * Map known substrings to actionable copy for users and support.
 */

export function formatFirebasePhoneOtpSendError(raw: string | undefined | null): string {
  const msg = String(raw || '').trim();
  if (!msg) return 'Failed to send verification code. Please try again.';

  const lower = msg.toLowerCase();
  if (lower.includes('billing_not_enabled') || lower.includes('billing not enabled')) {
    return (
      'SMS verification is not active for this Firebase project: billing is not enabled on Google Cloud. ' +
      'Ask your admin to upgrade the Firebase project to the Blaze plan (pay-as-you-go) in Firebase Console → ' +
      'Project settings → Upgrade, then enable billing. Phone Auth requires this for real SMS.'
    );
  }

  if (lower.includes('quota-exceeded') || lower.includes('quota exceeded')) {
    return 'SMS limit reached for today. Please try again later or contact support.';
  }

  return msg;
}

/** When client SDK fails here, server-side OTP might still work (e.g. alternate SMS provider). */
export function shouldAttemptServerOtpFallbackAfterClientFailure(errorText: string | undefined | null): boolean {
  const s = String(errorText || '').toLowerCase();
  if (!s) return false;
  if (s.includes('billing_not_enabled') || s.includes('billing not enabled')) return true;
  if (s.includes('internal') && s.includes('billing')) return true;
  return false;
}
