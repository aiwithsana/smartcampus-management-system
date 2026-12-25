import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  onAuthStateChanged,
  reload,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
} from 'firebase/auth';
import {
  auth,
  BOOTSTRAP_ADMIN_EMAIL,
  type FirebaseConnectionState,
  googleProvider,
  testConnection,
} from '../firebase';
import type { AcademyDB, InstitutionLevel, StaffInviteRecord } from '../types/academy';
import {
  bootstrapCloudSchool,
  claimStaffInvite,
  type CloudSchoolMember,
  type CloudSchoolSettingsDoc,
  type CloudUserProfile,
  fetchCloudUserState,
} from '../utils/cloudSync';
import { type DailyQuotaSnapshot, getDailyQuotaSnapshot } from '../utils/firestoreSchema';
import { formatCloudAuthError } from '../utils/cloudAuthHelpers';

export type CloudSyncState = 'idle' | 'syncing' | 'synced' | 'offline' | 'error';

interface FirebaseContextValue {
  firebaseUser: User | null;
  authLoading: boolean;
  emailVerified: boolean;
  isBootstrapAdminEmail: boolean;
  connectionState: FirebaseConnectionState;
  cloudProfile: CloudUserProfile | null;
  cloudMember: CloudSchoolMember | null;
  cloudSchool: CloudSchoolSettingsDoc | null;
  cloudSchoolId: string;
  pendingInvites: StaffInviteRecord[];
  stateLoading: boolean;
  quotaSnapshot: DailyQuotaSnapshot;
  syncState: CloudSyncState;
  syncMessage: string;
  setSyncStatus: (state: CloudSyncState, message?: string) => void;
  refreshQuota: () => void;
  refreshCloudState: () => Promise<void>;
  signInWithGoogle: () => Promise<void>;
  signInWithEmail: (email: string, password: string) => Promise<void>;
  sendPasswordReset: (email: string) => Promise<void>;
  resendVerificationEmail: () => Promise<void>;
  refreshEmailVerification: () => Promise<boolean>;
  bootstrapSchool: (opts: {
    academyName: string;
    adminName: string;
    institutionLevel: InstitutionLevel;
    seedFromDb?: AcademyDB | null;
  }) => Promise<void>;
  claimInvite: (invite: StaffInviteRecord) => Promise<void>;
  signOutCloud: () => Promise<void>;
}

const FirebaseContext = createContext<FirebaseContextValue | null>(null);

export const FirebaseProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [connectionState, setConnectionState] = useState<FirebaseConnectionState>('checking');
  const [cloudProfile, setCloudProfile] = useState<CloudUserProfile | null>(null);
  const [cloudMember, setCloudMember] = useState<CloudSchoolMember | null>(null);
  const [cloudSchool, setCloudSchool] = useState<CloudSchoolSettingsDoc | null>(null);
  const [pendingInvites, setPendingInvites] = useState<StaffInviteRecord[]>([]);
  const [stateLoading, setStateLoading] = useState(false);
  const [quotaSnapshot, setQuotaSnapshot] = useState<DailyQuotaSnapshot>(() => getDailyQuotaSnapshot());
  const [syncState, setSyncState] = useState<CloudSyncState>('idle');
  const [syncMessage, setSyncMessage] = useState('');

  const refreshQuota = useCallback(() => {
    setQuotaSnapshot(getDailyQuotaSnapshot());
  }, []);

  const setSyncStatus = useCallback((state: CloudSyncState, message = '') => {
    setSyncState(state);
    setSyncMessage(message);
    if (state === 'synced') {
      setConnectionState('connected');
    } else if (state === 'offline') {
      setConnectionState('offline');
    }
    setQuotaSnapshot(getDailyQuotaSnapshot());
  }, []);

  const refreshCloudStateForUser = useCallback(async (u: User | null) => {
    if (!u || !u.emailVerified) {
      setCloudProfile(null);
      setCloudMember(null);
      setCloudSchool(null);
      setPendingInvites([]);
      return;
    }
    setStateLoading(true);
    try {
      const state = await fetchCloudUserState(u);
      setCloudProfile(state.profile);
      setCloudMember(state.member);
      setCloudSchool(state.school);
      setPendingInvites(state.pendingInvites);
      setQuotaSnapshot(getDailyQuotaSnapshot());
    } catch (err) {
      const msg = (err instanceof Error ? err.message : String(err || '')).toLowerCase();
      if (msg.includes('offline') || msg.includes('unavailable') || msg.includes('network')) {
        console.warn('Cloud user state unavailable while offline:', err);
        setConnectionState('offline');
      } else {
        console.warn('Could not load cloud user state:', err);
      }
    } finally {
      setStateLoading(false);
    }
  }, []);

  const refreshCloudState = useCallback(async () => {
    await refreshCloudStateForUser(auth.currentUser);
  }, [refreshCloudStateForUser]);

  useEffect(() => {
    let alive = true;
    void testConnection().then((res) => {
      if (alive) setConnectionState(res);
    });
    const onOnline = () => {
      void testConnection().then((res) => {
        if (alive) setConnectionState(res);
      });
    };
    const onOffline = () => {
      if (alive) {
        setConnectionState('offline');
        setSyncState('offline');
        setSyncMessage('Offline — changes cached locally until reconnected');
      }
    };
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      alive = false;
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (u) => {
      setFirebaseUser(u);
      setAuthLoading(false);
      void refreshCloudStateForUser(u);
    });
    return unsub;
  }, [refreshCloudStateForUser]);

  const signInWithGoogle = useCallback(async () => {
    try {
      const res = await signInWithPopup(auth, googleProvider);
      setFirebaseUser(res.user);
      await refreshCloudStateForUser(res.user);
    } catch (err) {
      throw new Error(formatCloudAuthError(err, 'google'));
    }
  }, [refreshCloudStateForUser]);

  const signInWithEmail = useCallback(
    async (email: string, password: string) => {
      try {
        const res = await signInWithEmailAndPassword(auth, email.trim(), password);
        setFirebaseUser(res.user);
        if (res.user.emailVerified) {
          await refreshCloudStateForUser(res.user);
        }
      } catch (err) {
        throw new Error(formatCloudAuthError(err, 'email'));
      }
    },
    [refreshCloudStateForUser]
  );

  const sendPasswordReset = useCallback(async (email: string) => {
    try {
      await sendPasswordResetEmail(auth, email.trim());
    } catch (err) {
      throw new Error(formatCloudAuthError(err, 'reset'));
    }
  }, []);

  const resendVerificationEmail = useCallback(async () => {
    if (!auth.currentUser) throw new Error('Sign in first to send a verification email.');
    try {
      await sendEmailVerification(auth.currentUser);
    } catch (err) {
      throw new Error(formatCloudAuthError(err, 'email'));
    }
  }, []);

  const refreshEmailVerification = useCallback(async () => {
    if (!auth.currentUser) return false;
    await reload(auth.currentUser);
    await auth.currentUser.getIdToken(true);
    setFirebaseUser({ ...auth.currentUser } as User);
    if (auth.currentUser.emailVerified) {
      await refreshCloudStateForUser(auth.currentUser);
      return true;
    }
    return false;
  }, [refreshCloudStateForUser]);

  const bootstrapSchool = useCallback(
    async (opts: {
      academyName: string;
      adminName: string;
      institutionLevel: InstitutionLevel;
      seedFromDb?: AcademyDB | null;
    }) => {
      if (!auth.currentUser) throw new Error('Sign in first.');
      const res = await bootstrapCloudSchool(auth.currentUser, opts);
      setCloudSchool(res.school);
      setCloudMember(res.member);
      setCloudProfile(res.profile);
      setPendingInvites([]);
      setQuotaSnapshot(getDailyQuotaSnapshot());
    },
    []
  );

  const claimInvite = useCallback(async (invite: StaffInviteRecord) => {
    if (!auth.currentUser) throw new Error('Sign in first.');
    const res = await claimStaffInvite(auth.currentUser, invite);
    setCloudMember(res.member);
    setCloudProfile(res.profile);
    if (res.school) setCloudSchool(res.school);
    setPendingInvites([]);
    setQuotaSnapshot(getDailyQuotaSnapshot());
  }, []);

  const signOutCloud = useCallback(async () => {
    await signOut(auth);
    setFirebaseUser(null);
    setCloudProfile(null);
    setCloudMember(null);
    setCloudSchool(null);
    setPendingInvites([]);
    setSyncState('idle');
    setSyncMessage('');
  }, []);

  const emailVerified = Boolean(firebaseUser?.emailVerified);
  const isBootstrapAdminEmail =
    Boolean(firebaseUser?.email) &&
    firebaseUser!.email!.toLowerCase() === BOOTSTRAP_ADMIN_EMAIL.toLowerCase();

  return (
    <FirebaseContext.Provider
      value={{
        firebaseUser,
        authLoading,
        emailVerified,
        isBootstrapAdminEmail,
        connectionState,
        cloudProfile,
        cloudMember,
        cloudSchool,
        cloudSchoolId: cloudMember?.schoolId || cloudProfile?.schoolId || cloudSchool?.id || '',
        pendingInvites,
        stateLoading,
        quotaSnapshot,
        syncState,
        syncMessage,
        setSyncStatus,
        refreshQuota,
        refreshCloudState,
        signInWithGoogle,
        signInWithEmail,
        sendPasswordReset,
        resendVerificationEmail,
        refreshEmailVerification,
        bootstrapSchool,
        claimInvite,
        signOutCloud,
      }}
    >
      {children}
    </FirebaseContext.Provider>
  );
};

export function useFirebase(): FirebaseContextValue {
  const ctx = useContext(FirebaseContext);
  if (!ctx) throw new Error('useFirebase must be used inside <FirebaseProvider>');
  return ctx;
}
