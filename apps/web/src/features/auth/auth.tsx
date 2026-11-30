import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInAnonymously,
  signInWithEmailAndPassword,
  signOut as firebaseSignOut,
  type User,
} from 'firebase/auth';
import { getFirebase } from '../../firebase/client';

interface AuthState {
  user: User | null;
  loading: boolean;
  configured: boolean;
  signIn: (email: string, password: string) => Promise<void>;
  register: (email: string, password: string) => Promise<void>;
  resetPassword: (email: string) => Promise<void>;
  startDemo: () => Promise<User>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const fb = getFirebase();
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(Boolean(fb));

  useEffect(() => {
    if (!fb) return;
    return onAuthStateChanged(fb.auth, (next) => {
      setUser(next);
      setLoading(false);
    });
  }, [fb]);

  const value = useMemo<AuthState>(() => {
    const auth = (): NonNullable<typeof fb>['auth'] => {
      if (!fb) throw new Error('Firebase is not configured for this build.');
      return fb.auth;
    };
    return {
      user,
      loading,
      configured: Boolean(fb),
      async signIn(email, password) {
        await signInWithEmailAndPassword(auth(), email.trim(), password);
      },
      async register(email, password) {
        const cred = await createUserWithEmailAndPassword(auth(), email.trim(), password);
        await sendEmailVerification(cred.user);
      },
      async resetPassword(email) {
        await sendPasswordResetEmail(auth(), email.trim());
      },
      async startDemo() {
        const current = auth().currentUser;
        if (current) return current;
        return (await signInAnonymously(auth())).user;
      },
      async signOut() {
        await firebaseSignOut(auth());
      },
    };
  }, [fb, user, loading]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}

export function authErrorMessage(error: unknown): string {
  const code = typeof error === 'object' && error && 'code' in error ? String((error as { code: unknown }).code) : '';
  switch (code) {
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'The email or password is not correct.';
    case 'auth/email-already-in-use':
      return 'An account with this email already exists. Sign in instead.';
    case 'auth/weak-password':
      return 'Use a password with at least 8 characters.';
    case 'auth/invalid-email':
      return 'Enter a valid email address.';
    case 'auth/network-request-failed':
      return 'You are offline. Connect to sign in.';
    case 'auth/too-many-requests':
      return 'Too many attempts. Wait a few minutes and try again.';
    case 'auth/expired-action-code':
    case 'auth/invalid-action-code':
      return 'This link has expired. Request a new one.';
    case 'auth/admin-restricted-operation':
    case 'auth/operation-not-allowed':
      return 'This sign-in method is not enabled for this project.';
    default:
      if (/app-check|appCheck/i.test(code)) return 'This app could not be verified. Reload the page and try again.';
      return 'Something went wrong. Try again.';
  }
}
