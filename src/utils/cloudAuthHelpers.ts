export interface CloudStepHint {
  stepBadge: string;
  summary: string;
}

export function isLoopbackIpHost(hostname: string): boolean {
  const clean = String(hostname || '').trim().toLowerCase();
  return clean === '127.0.0.1' || clean === '[::1]' || clean === '::1';
}

export function isLocalhostHost(hostname: string): boolean {
  return String(hostname || '').trim().toLowerCase() === 'localhost';
}

export function buildLocalhostOriginUrl(currentHref: string): string | null {
  try {
    const parsed = new URL(currentHref);
    if (!isLoopbackIpHost(parsed.hostname)) return null;
    parsed.hostname = 'localhost';
    return parsed.toString();
  } catch {
    return null;
  }
}

export function buildLoopbackIpOriginUrl(currentHref: string): string | null {
  try {
    const parsed = new URL(currentHref);
    if (!isLocalhostHost(parsed.hostname)) return null;
    parsed.hostname = '127.0.0.1';
    return parsed.toString();
  } catch {
    return null;
  }
}

export function formatCloudAuthError(
  err: unknown,
  context: 'google' | 'email' | 'reset' = 'google',
  currentHost?: string
): string {
  const raw = err instanceof Error ? err.message : String(err || '');
  const lower = raw.toLowerCase();

  if (lower.includes('auth/popup-blocked')) {
    return 'Sign-in popup was blocked by your browser. Please allow popups for this site in the address bar and click "Sign In with Google (Cloud)" again.';
  }
  if (lower.includes('auth/popup-closed-by-user') || lower.includes('auth/cancelled-popup-request')) {
    return 'Google Sign-In popup was closed before completing login. Click "Sign In with Google (Cloud)" and select your Google account to continue.';
  }
  if (lower.includes('auth/unauthorized-domain')) {
    const host =
      currentHost ||
      (typeof window !== 'undefined' ? window.location.hostname || window.location.origin : '');
    if (isLocalhostHost(host)) {
      return `Domain "localhost" is not authorized in Firebase Auth yet. Click "Switch to 127.0.0.1" (already authorized in this project) or add "localhost" under Firebase Console -> Authentication -> Settings -> Authorized domains.`;
    }
    if (isLoopbackIpHost(host)) {
      return `Domain "${host}" is not authorized in Firebase Auth. Switch to "localhost" (button below) or add "${host}" under Firebase Console -> Authentication -> Settings -> Authorized domains.`;
    }
    if (host) {
      return `Domain "${host}" is not authorized in Firebase Auth yet. Add "${host}" under Firebase Console -> Authentication -> Settings -> Authorized domains.`;
    }
    return 'This app domain is not authorized in Firebase Auth yet. Add this domain under Firebase Console -> Authentication -> Settings -> Authorized domains.';
  }
  if (lower.includes('auth/operation-not-allowed') || lower.includes('auth/admin-restricted-operation')) {
    return context === 'email'
      ? 'Email/Password sign-in is not enabled in Firebase Console yet. Enable it under Authentication -> Sign-in method, or use "Sign In with Google (Cloud)".'
      : 'Google Sign-In provider is not enabled in Firebase Console -> Authentication -> Sign-in method.';
  }
  if (
    lower.includes('auth/invalid-credential') ||
    lower.includes('auth/wrong-password') ||
    lower.includes('auth/user-not-found')
  ) {
    return 'Invalid cloud email or password. Use "Sign In with Google (Cloud)" if you were invited via Google, or check the email/password created by your Admin.';
  }
  if (lower.includes('auth/invalid-email')) {
    return 'Please enter a valid email address (for example, teacher@school.org).';
  }
  if (lower.includes('auth/too-many-requests')) {
    return 'Too many login attempts. Please wait a few minutes or reset your password.';
  }
  if (lower.includes('auth/network-request-failed')) {
    return 'Network error reaching Firebase Cloud. Check your internet connection or use local offline Sign In below.';
  }

  return raw || 'Cloud authentication failed.';
}

export function getCloudLoginStepHint(params: {
  hasUser: boolean;
  emailVerified: boolean;
  hasMember: boolean;
  isBootstrapAdmin: boolean;
  pendingInvitesCount: number;
  bootstrapEmail: string;
}): CloudStepHint {
  if (!params.hasUser) {
    return {
      stepBadge: 'Step 1 of 2',
      summary: `Owner (${params.bootstrapEmail}): click "Sign In with Google (Cloud)" to create/open your Cloud School. Staff & Students: ask your Admin to invite your email in Users & Access first, then sign in with Google or Staff Email.`,
    };
  }
  if (!params.emailVerified) {
    return {
      stepBadge: 'Step 2 of 2',
      summary: 'Check your email inbox, click the verification link, then click "I Have Verified — Refresh".',
    };
  }
  if (params.hasMember) {
    return {
      stepBadge: 'Connected',
      summary: 'Cloud membership verified. Syncing your campus workspace.',
    };
  }
  if (params.pendingInvitesCount > 0) {
    return {
      stepBadge: 'Step 2 of 2',
      summary: 'Invitation found! Click "Join Cloud Campus" below to activate your account.',
    };
  }
  if (params.isBootstrapAdmin) {
    return {
      stepBadge: 'Step 2 of 2',
      summary: 'Enter your School Name below and click "Create Central Cloud School & Enter".',
    };
  }
  return {
    stepBadge: 'Invite Required',
    summary: 'Your Google account is signed in, but no School Admin invitation exists for this email yet.',
  };
}
