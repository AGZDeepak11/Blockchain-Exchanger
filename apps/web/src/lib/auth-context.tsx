import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { AuthenticatedUserDto, AuthSessionResponse } from '@visionx/shared';
import { exchangeApi, loadStoredTokens, saveStoredTokens } from './exchange-api';

interface AuthContextValue {
  user: (AuthenticatedUserDto & {
    feeTier: { name: string; makerFeeRate: string; takerFeeRate: string } | null;
    kycRecord: { status: string; rejectionReason?: string | null } | null;
  }) | null;
  isLoading: boolean;
  isAuthenticated: boolean;
  applySession: (session: AuthSessionResponse) => void;
  refreshUser: () => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthContextValue['user']>(null);
  const [isLoading, setIsLoading] = useState<boolean>(Boolean(loadStoredTokens()));

  const refreshUser = useCallback(async () => {
    const tokens = loadStoredTokens();
    if (!tokens) {
      setUser(null);
      setIsLoading(false);
      return;
    }
    try {
      const me = await exchangeApi.getMe();
      setUser(me);
    } catch {
      saveStoredTokens(null);
      setUser(null);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshUser();
  }, [refreshUser]);

  const applySession = useCallback((session: AuthSessionResponse) => {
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

  const logout = useCallback(async () => {
    try {
      if (loadStoredTokens()) {
        await exchangeApi.logout();
      }
    } catch {
      // Ignore logout transport failure
    } finally {
      saveStoredTokens(null);
      setUser(null);
    }
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        isLoading,
        isAuthenticated: Boolean(user),
        applySession,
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
