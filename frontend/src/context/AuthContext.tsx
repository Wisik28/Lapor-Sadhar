'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { usePathname, useRouter } from 'next/navigation';
import {
  clearAuthSession,
  getCurrentAuthUser,
  isAuthenticated,
  resolveAuthScope,
  subscribeAuthSessionSync,
  syncCurrentTabSessionCookie,
  type AuthScope,
  type AuthUser,
} from '@/lib/auth';

const PUBLIC_PATHS = [
  '/login',
  '/register',
  '/forgot-password',
  '/admin/login',
  '/admin/forgot-password',
];

type AuthContextValue = {
  user: AuthUser | null;
  scope: AuthScope;
  isLoading: boolean;
  isAuthenticated: boolean;
  refresh: (targetScope?: AuthScope) => void;
  logout: () => Promise<void>;
};

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export function AuthProvider({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const activeScope = resolveAuthScope(pathname);

  const [authState, setAuthState] = useState<{
    scope: AuthScope;
    user: AuthUser | null;
    ready: boolean;
  }>({
    scope: activeScope,
    user: null,
    ready: false,
  });

  const refresh = useCallback(
    (targetScope?: AuthScope) => {
      const resolvedScope = targetScope ?? activeScope;
      const currentUser = getCurrentAuthUser(resolvedScope);
      const hasSession = !!currentUser && isAuthenticated(resolvedScope);
      setAuthState({
        scope: resolvedScope,
        user: hasSession ? currentUser : null,
        ready: true,
      });
    },
    [activeScope],
  );

  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => {
      if (active) {
        refresh(activeScope);
      }
    });
    void syncCurrentTabSessionCookie(activeScope);
    return () => {
      active = false;
    };
  }, [activeScope, pathname, refresh]);

  useEffect(() => {
    const normalizedPath = pathname?.replace(/\/+$/, '') || '/';
    const isPublic = PUBLIC_PATHS.includes(normalizedPath);

    return subscribeAuthSessionSync(
      activeScope,
      () => refresh(activeScope),
      () => {
        refresh(activeScope);
        if (!isPublic) {
          router.replace(activeScope === 'admin' ? '/admin/login' : '/login');
        }
      },
    );
  }, [activeScope, pathname, refresh, router]);

  const logout = useCallback(async () => {
    await clearAuthSession(activeScope === 'admin');
    setAuthState({
      scope: activeScope,
      user: null,
      ready: true,
    });
  }, [activeScope]);

  const isLoading = !authState.ready || authState.scope !== activeScope;

  const value = useMemo<AuthContextValue>(
    () => ({
      user: isLoading ? null : authState.user,
      scope: activeScope,
      isLoading,
      isAuthenticated: !isLoading && !!authState.user,
      refresh,
      logout,
    }),
    [authState.user, activeScope, isLoading, refresh, logout],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);

  if (!context) {
    throw new Error('useAuth must be used within AuthProvider');
  }

  return context;
}
