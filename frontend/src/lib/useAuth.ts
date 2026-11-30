import { useEffect, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import {
  getCurrentAuthUser,
  isAuthenticated,
  resolveAuthScope,
  subscribeAuthSessionSync,
  syncCurrentTabSessionCookie,
  type AuthUser,
} from '@/lib/auth';

/**
 * Hook untuk proteksi halaman pelapor yang memerlukan autentikasi.
 * Terisolasi ke scope 'user' sehingga tidak terpengaruh sesi admin di tab lain.
 */
export function useAuthProtection() {
  const router = useRouter();
  const [isLoading, setIsLoading] = useState(true);
  const [user, setUser] = useState<AuthUser | null>(null);

  useEffect(() => {
    const checkAuth = () => {
      const currentUser = getCurrentAuthUser('user');

      if (!currentUser || !isAuthenticated('user')) {
        setUser(null);
        setIsLoading(false);
        router.replace('/login');
        return;
      }

      setUser(currentUser);
      setIsLoading(false);
    };

    checkAuth();
    void syncCurrentTabSessionCookie('user');

    return subscribeAuthSessionSync('user', checkAuth, () => {
      setUser(null);
      router.replace('/login');
    });
  }, [router]);

  return { isLoading, user };
}

/**
 * Hook untuk proteksi halaman admin.
 * Terisolasi ke scope 'admin' sehingga sesi pelapor di tab lain tidak mengganggu halaman admin.
 */
export function useAdminProtection() {
  const router = useRouter();
  const [isLoading, setIsLoading] = useState(true);
  const [user, setUser] = useState<AuthUser | null>(null);

  useEffect(() => {
    const checkAuth = () => {
      const currentUser = getCurrentAuthUser('admin');

      if (!currentUser || !isAuthenticated('admin')) {
        setUser(null);
        setIsLoading(false);
        router.replace('/admin/login');
        return;
      }

      if (currentUser.role !== 'Admin') {
        setUser(null);
        setIsLoading(false);
        router.replace('/buat-laporan');
        return;
      }

      setUser(currentUser);
      setIsLoading(false);
    };

    checkAuth();
    void syncCurrentTabSessionCookie('admin');

    return subscribeAuthSessionSync('admin', checkAuth, () => {
      setUser(null);
      router.replace('/admin/login');
    });
  }, [router]);

  return { isLoading, user };
}

/**
 * Hook untuk mendapatkan current user sesuai scope rute aktif
 */
export function useCurrentUser() {
  const pathname = usePathname();
  const scope = resolveAuthScope(pathname);
  const [user, setUser] = useState<AuthUser | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    const syncUser = () => {
      const currentUser = getCurrentAuthUser(scope);
      setUser(currentUser);
      setIsLoading(false);
    };

    syncUser();
    return subscribeAuthSessionSync(scope, syncUser);
  }, [scope]);

  return { user, isLoading };
}
