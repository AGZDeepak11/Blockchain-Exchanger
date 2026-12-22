import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { AuthenticatedUserDto, AuthSessionResponse, RoleType } from '@visionx/shared';
import { exchangeApi, loadStoredTokens, saveStoredTokens } from './exchange-api';

const PREVIEW_SESSION_KEY = 'exchanger_preview_user';

interface AuthContextValue {
  user: (AuthenticatedUserDto & {
    feeTier: { name: string; makerFeeRate: string; takerFeeRate: string } | null;
    kycRecord: { status: string; rejectionReason?: string | null } | null;
  }) | null;
  isLoading: boolean;
  isAuthenticated: boolean;
  isPreviewSession: boolean;
  applySession: (session: AuthSessionResponse) => void;
  applyPreviewSession: (profile: { email: string; displayName?: string }) => void;
  refreshUser: () => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function loadPreviewUser(): AuthContextValue['user'] {
  try {
    const raw = sessionStorage.getItem(PREVIEW_SESSION_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as AuthContextValue['user'];
  } catch {
    return null;
  }
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthContextValue['user']>(() =>
    loadStoredTokens() ? null : loadPreviewUser(),
  );
  const [isPreviewSession, setIsPreviewSession] = useState<boolean>(() =>
    Boolean(!loadStoredTokens() && loadPreviewUser()),
  );
  const [isLoading, setIsLoading] = useState<boolean>(Boolean(loadStoredTokens()));

  const refreshUser = useCallback(async () => {
    const tokens = loadStoredTokens();
    if (!tokens) {
      const preview = loadPreviewUser();
      setUser(preview);
      setIsPreviewSession(Boolean(preview));
      setIsLoading(false);
      return;
    }
    try {
      const me = await exchangeApi.getMe();
      setUser(me);
      setIsPreviewSession(false);
    } catch {
      saveStoredTokens(null);
      setUser(null);
      setIsPreviewSession(false);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshUser();
  }, [refreshUser]);

  const applySession = useCallback((session: AuthSessionResponse) => {
    sessionStorage.removeItem(PREVIEW_SESSION_KEY);
    setIsPreviewSession(false);
    saveStoredTokens({
      accessToken: session.accessToken,
      refreshToken: session.refreshToken,
    });
    setUser({
      ...session.user,
      feeTier: null,
      kycRecord: null,
    });
    void refreshUser();
  }, [refreshUser]);

  const applyPreviewSession = useCallback((profile: { email: string; displayName?: string }) => {
    saveStoredTokens(null);
    const previewUser: NonNullable<AuthContextValue['user']> = {
      id: `preview-${profile.email.toLowerCase()}`,
      email: profile.email,
      username: profile.displayName ?? profile.email.split('@')[0] ?? 'trader',
      status: 'ACTIVE',
      emailVerifiedAt: new Date().toISOString(),
      twoFactorEnabled: false,
      isSimulatedAccount: true,
      kycStatus: 'UNVERIFIED',
      roles: [RoleType.TRADER],
      createdAt: new Date().toISOString(),
      feeTier: null,
      kycRecord: null,
    };
    sessionStorage.setItem(PREVIEW_SESSION_KEY, JSON.stringify(previewUser));
    setIsPreviewSession(true);
    setUser(previewUser);
    setIsLoading(false);
  }, []);

  const logout = useCallback(async () => {
    try {
      if (loadStoredTokens()) {
        await exchangeApi.logout();
      }
    } catch {
      // Ignore logout transport failure
    } finally {
      saveStoredTokens(null);
      sessionStorage.removeItem(PREVIEW_SESSION_KEY);
      setIsPreviewSession(false);
      setUser(null);
    }
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        isLoading,
        isAuthenticated: Boolean(user),
        isPreviewSession,
        applySession,
        applyPreviewSession,
        refreshUser,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
