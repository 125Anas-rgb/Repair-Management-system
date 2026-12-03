import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { api, loadSession, saveSession, setOnSessionExpired } from '../lib/api';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [session, setSession] = useState(() => loadSession());
  const [checking, setChecking] = useState(Boolean(loadSession()));

  const clear = useCallback(() => {
    saveSession(null);
    setSession(null);
  }, []);

  /** Store a full session returned by login, register or change-password. */
  const applySession = useCallback((data) => {
    saveSession(data);
    setSession(data);
  }, []);

  /** Reload user, shops and role from the server (e.g. after editing the shop name). */
  const refreshMe = useCallback(async () => {
    const { data } = await api.get('/auth/me');
    const next = { ...loadSession(), ...data };
    saveSession(next);
    setSession(next);
    return next;
  }, []);

  // Confirm a stored session is still valid when the app opens.
  useEffect(() => {
    setOnSessionExpired(clear);
    if (!loadSession()) return;
    refreshMe()
      .catch(() => clear())
      .finally(() => setChecking(false));
  }, [clear, refreshMe]);

  const login = useCallback(
    async (identifier, password) => {
      const { data } = await api.post('/auth/login', { identifier, password });
      applySession(data);
      return data;
    },
    [applySession],
  );

  const logout = useCallback(async () => {
    const current = loadSession();
    clear();
    if (current?.refreshToken) {
      api.post('/auth/logout', { refreshToken: current.refreshToken }).catch(() => {});
    }
  }, [clear]);

  const value = useMemo(
    () => ({
      session,
      user: session?.user || null,
      shop: session?.activeShop || null,
      roles: session?.activeShop?.roles || [],
      isAdmin: Boolean(session?.activeShop?.isAdmin),
      memberships: session?.memberships || [],
      checking,
      login,
      logout,
      applySession,
      refreshMe,
    }),
    [session, checking, login, logout, applySession, refreshMe],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

// eslint-disable-next-line react-refresh/only-export-components
export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
