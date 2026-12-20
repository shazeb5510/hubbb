import { auth } from './firebase';

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: Array<{
      providerId?: string | null;
      email?: string | null;
    }>;
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export type AuthProviderKind = 'email' | 'google' | 'apple';

export function formatFriendlyError(error: unknown, provider?: AuthProviderKind): string {
  const raw = error instanceof Error ? error.message : String(error);
  let inner = raw;
  try {
    const parsed = JSON.parse(raw) as Partial<FirestoreErrorInfo>;
    if (typeof parsed.error === 'string') {
      inner = parsed.error;
    }
  } catch {
    // non-JSON error
  }
  const lower = inner.toLowerCase();
  if (lower.includes('quota exceeded') || lower.includes('resource-exhausted')) {
    return 'Firestore daily quota exceeded. Quota resets at midnight Pacific time.';
  }
  if (lower.includes('missing or insufficient permissions') || lower.includes('permission-denied')) {
    if (auth.currentUser && !auth.currentUser.emailVerified) {
      return 'Please verify your email address (or sign in with Google or Apple) to perform this action.';
    }
    return 'You do not have permission for this action.';
  }
  if (lower.includes('auth/operation-not-allowed')) {
    if (provider === 'apple') {
      return 'Sign in with Apple is not enabled yet in Firebase Console. Enable Apple under Authentication → Sign-in method (or use Google above).';
    }
    if (provider === 'google') {
      return 'Google sign-in is not enabled yet in Firebase Console. Enable Google under Authentication → Sign-in method.';
    }
    return 'Email/Password sign-in is not enabled yet in Firebase Console. Use "Continue with Google" above, or enable Email/Password under Authentication → Sign-in method.';
  }
  if (lower.includes('auth/account-exists-with-different-credential')) {
    return 'An account already exists with this email using a different sign-in method (such as Google or Email/Password). Please sign in with that provider instead.';
  }
  if (lower.includes('auth/unauthorized-domain')) {
    return 'This website domain is not yet authorized in Firebase Console → Authentication → Settings → Authorized domains.';
  }
  if (lower.includes('auth/email-already-in-use')) {
    return 'An account with this email already exists.';
  }
  if (lower.includes('auth/invalid-credential') || lower.includes('auth/wrong-password') || lower.includes('auth/user-not-found')) {
    return 'Invalid email or password.';
  }
  if (lower.includes('auth/weak-password')) {
    return 'Password should be at least 6 characters.';
  }
  if (lower.includes('auth/popup-closed-by-user') || lower.includes('auth/cancelled-popup-request')) {
    return 'Sign-in popup was closed before finishing.';
  }
  if (lower.includes('auth/popup-blocked')) {
    return 'Popup was blocked by your browser. Please allow popups and try again.';
  }
  if (lower.includes('auth/requires-recent-login')) {
    return 'For your security, please log out and sign back in before deleting your account.';
  }
  if (lower.includes('the client is offline')) {
    return 'Unable to reach Firebase right now. Please check your connection.';
  }
  return inner || 'Something went wrong. Please try again.';
}
