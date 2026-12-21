import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { getStoredToken, setStoredToken } from '../services/api.js';
import { authService } from '../services/authService.js';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [sessions, setSessions] = useState([]);
  const [token, setToken] = useState(() => getStoredToken());
  const [loading, setLoading] = useState(() => Boolean(getStoredToken()));

  const refreshProfile = useCallback(async () => {
    const current = getStoredToken();
    if (!current) {
      setUser(null);
      setSessions([]);
      setLoading(false);
      return null;
    }
    try {
      const data = await authService.getProfile();
      setUser(data.user);
      setSessions(data.sessions || []);
      return data.user;
    } catch {
      setStoredToken(null);
      setToken(null);
      setUser(null);
      setSessions([]);
      return null;
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshProfile();
  }, [refreshProfile]);

  useEffect(() => {
    const onUnauthorized = () => {
      setToken(null);
      setUser(null);
      setSessions([]);
      setLoading(false);
    };
    window.addEventListener('cx:unauthorized', onUnauthorized);
    return () => window.removeEventListener('cx:unauthorized', onUnauthorized);
  }, []);

  const applyAuthSession = useCallback((authData) => {
    setStoredToken(authData.token);
    setToken(authData.token);
    setUser(authData.user);
    setLoading(false);
  }, []);

  const login = useCallback(
    async (credentials) => {
      const authData = await authService.login(credentials);
      applyAuthSession(authData);
      await refreshProfile();
      return authData;
    },
    [applyAuthSession, refreshProfile],
  );

  const register = useCallback(
    async (payload) => {
      const authData = await authService.register(payload);
      applyAuthSession(authData);
      await refreshProfile();
      return authData;
    },
    [applyAuthSession, refreshProfile],
  );

  const logout = useCallback(async () => {
    try {
      if (getStoredToken()) {
        await authService.logout();
      }
    } catch {
      // Clear local session regardless of network errors
    } finally {
      setStoredToken(null);
      setToken(null);
      setUser(null);
      setSessions([]);
    }
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        sessions,
        token,
        loading,
        isAuthenticated: Boolean(user && token),
        login,
        register,
        logout,
        refreshProfile,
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
