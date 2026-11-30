// Utilities untuk mengelola session autentikasi secara terisolasi per tab dan per scope (pelapor vs admin)

export interface AuthUser {
  nomor_identitas?: string;
  nim?: string;
  admin_id?: number | string;
  username?: string;
  email?: string;
  nama: string;
  no_handphone?: string;
  campus?: string;
  role_detail?: string;
  jabatan?: string;
  jabatan_label?: string;
  tipe_user?: "mahasiswa" | "karyawan" | string;
  role: "Mahasiswa" | "Karyawan" | "Admin" | string;
}

export type AuthScope = "user" | "admin";

interface StoredAuthSession {
  user: AuthUser;
  token: string;
  loginTime: number;
  expiryTime: number;
}

interface AuthSyncMessage {
  type: "logout";
  scope: AuthScope;
  token: string | null;
  ts: number;
}

// Fallback TTL selaras dengan backend (8 jam admin, 12 jam pelapor)
const ADMIN_SESSION_TIMEOUT_MS = 8 * 60 * 60 * 1000;
const USER_SESSION_TIMEOUT_MS = 12 * 60 * 60 * 1000;

const AUTH_SYNC_CHANNEL_NAME = "lapor_sadhar_auth_sync";
const AUTH_SYNC_STORAGE_KEY = "lapor_sadhar_auth_sync_event";
const LOCAL_AUTH_CHANGE_EVENT = "lapor-sadhar-auth-change";

const TAB_SESSION_KEYS: Record<AuthScope, string> = {
  user: "lapor_sadhar_tab_session_user",
  admin: "lapor_sadhar_tab_session_admin",
};

const TAB_LOGGED_OUT_KEYS: Record<AuthScope, string> = {
  user: "lapor_sadhar_tab_logged_out_user",
  admin: "lapor_sadhar_tab_logged_out_admin",
};

const LOCAL_STORAGE_KEYS: Record<
  AuthScope,
  {
    token: string;
    user: string;
    loginTime: string;
    expiryTime: string;
    cookieName: string;
  }
> = {
  user: {
    token: "auth_token",
    user: "user_session",
    loginTime: "user_session_login_time",
    expiryTime: "user_session_expiry_time",
    cookieName: "user_session",
  },
  admin: {
    token: "admin_token",
    user: "admin_session",
    loginTime: "admin_session_login_time",
    expiryTime: "admin_session_expiry_time",
    cookieName: "admin_session",
  },
};

export function resolveAuthScope(pathname?: string | null): AuthScope {
  const targetPath =
    pathname ??
    (typeof window !== "undefined" ? window.location.pathname : "");

  if (targetPath === "/admin" || targetPath.startsWith("/admin/")) {
    return "admin";
  }

  return "user";
}

function normalizeScope(scopeOrIsAdmin?: boolean | AuthScope): AuthScope {
  if (typeof scopeOrIsAdmin === "boolean") {
    return scopeOrIsAdmin ? "admin" : "user";
  }
  if (scopeOrIsAdmin === "admin" || scopeOrIsAdmin === "user") {
    return scopeOrIsAdmin;
  }
  return resolveAuthScope();
}

function isUserValidForScope(user: AuthUser | null, scope: AuthScope): user is AuthUser {
  if (!user || typeof user !== "object") return false;
  if (scope === "admin") {
    return user.role === "Admin";
  }
  return user.role !== "Admin";
}

function resolveExpiryTimestamp(
  scope: AuthScope,
  expiresAt?: string | null,
  preserveExisting: boolean = false
): number {
  if (expiresAt) {
    const parsed = Date.parse(expiresAt);
    if (Number.isFinite(parsed) && parsed > Date.now()) {
      return parsed;
    }
  }

  if (preserveExisting && typeof window !== "undefined") {
    const tabSession = readTabSession(scope);
    if (tabSession && Number.isFinite(tabSession.expiryTime) && tabSession.expiryTime > Date.now()) {
      return tabSession.expiryTime;
    }

    const keys = LOCAL_STORAGE_KEYS[scope];
    const existing = Number(
      window.localStorage.getItem(keys.expiryTime) ??
        window.localStorage.getItem("session_expiry_time")
    );
    if (Number.isFinite(existing) && existing > Date.now()) {
      return existing;
    }
  }

  return Date.now() + (scope === "admin" ? ADMIN_SESSION_TIMEOUT_MS : USER_SESSION_TIMEOUT_MS);
}

function readTabSession(scope: AuthScope): StoredAuthSession | null {
  if (typeof window === "undefined") return null;

  try {
    const raw = window.sessionStorage.getItem(TAB_SESSION_KEYS[scope]);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredAuthSession>;
    const parsedUser = parsed?.user ?? null;
    if (
      !parsed ||
      typeof parsed.token !== "string" ||
      !parsed.token ||
      !isUserValidForScope(parsedUser, scope)
    ) {
      return null;
    }

    return {
      user: parsedUser,
      token: parsed.token,
      loginTime: Number(parsed.loginTime) || Date.now(),
      expiryTime: Number(parsed.expiryTime) || 0,
    };
  } catch {
    return null;
  }
}

function writeTabSession(scope: AuthScope, session: StoredAuthSession): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.removeItem(TAB_LOGGED_OUT_KEYS[scope]);
    window.sessionStorage.setItem(TAB_SESSION_KEYS[scope], JSON.stringify(session));
  } catch {
    // Abaikan jika sessionStorage tidak tersedia
  }
}

function removeTabSession(scope: AuthScope, markLoggedOut: boolean = false): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.removeItem(TAB_SESSION_KEYS[scope]);
    if (markLoggedOut) {
      window.sessionStorage.setItem(TAB_LOGGED_OUT_KEYS[scope], "1");
    }
  } catch {
    // Abaikan error storage
  }
}

function isTabMarkedLoggedOut(scope: AuthScope): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.sessionStorage.getItem(TAB_LOGGED_OUT_KEYS[scope]) === "1";
  } catch {
    return false;
  }
}

function readLocalFallbackSession(scope: AuthScope): {
  session: StoredAuthSession | null;
  expired: boolean;
  expiredToken: string | null;
} {
  if (typeof window === "undefined") return { session: null, expired: false, expiredToken: null };

  const keys = LOCAL_STORAGE_KEYS[scope];
  const token = window.localStorage.getItem(keys.token);
  if (!token) {
    return { session: null, expired: false, expiredToken: null };
  }

  // Dukungan migrasi sesi lama yang masih memakai key "user_session" / "session_expiry_time"
  const rawUser =
    window.localStorage.getItem(keys.user) ??
    (scope === "admin" ? window.localStorage.getItem("user_session") : null);

  if (!rawUser) {
    return { session: null, expired: false, expiredToken: null };
  }

  let parsedUser: AuthUser | null = null;
  try {
    parsedUser = JSON.parse(rawUser) as AuthUser;
  } catch {
    return { session: null, expired: false, expiredToken: null };
  }

  if (!isUserValidForScope(parsedUser, scope)) {
    return { session: null, expired: false, expiredToken: null };
  }

  const rawExpiry =
    window.localStorage.getItem(keys.expiryTime) ??
    window.localStorage.getItem("session_expiry_time");
  const expiryTime = rawExpiry ? Number(rawExpiry) : NaN;

  if (!Number.isFinite(expiryTime) || Date.now() > expiryTime) {
    return { session: null, expired: true, expiredToken: token };
  }

  const rawLoginTime =
    window.localStorage.getItem(keys.loginTime) ??
    window.localStorage.getItem("session_login_time");
  const loginTime = rawLoginTime && Number.isFinite(Number(rawLoginTime))
    ? Number(rawLoginTime)
    : Date.now();

  return {
    session: {
      user: parsedUser,
      token,
      loginTime,
      expiryTime,
    },
    expired: false,
    expiredToken: null,
  };
}

function writeLocalSession(scope: AuthScope, session: StoredAuthSession): void {
  if (typeof window === "undefined") return;
  const keys = LOCAL_STORAGE_KEYS[scope];
  window.localStorage.setItem(keys.user, JSON.stringify(session.user));
  window.localStorage.setItem(keys.loginTime, String(session.loginTime));
  window.localStorage.setItem(keys.expiryTime, String(session.expiryTime));
  window.localStorage.setItem(keys.token, session.token);
}

function removeLocalSession(scope: AuthScope): void {
  if (typeof window === "undefined") return;
  const keys = LOCAL_STORAGE_KEYS[scope];
  window.localStorage.removeItem(keys.user);
  window.localStorage.removeItem(keys.loginTime);
  window.localStorage.removeItem(keys.expiryTime);
  window.localStorage.removeItem(keys.token);

  // Bersihkan key legacy hanya jika memang milik scope yang sedang dihapus
  try {
    const legacyUserRaw = window.localStorage.getItem("user_session");
    if (legacyUserRaw) {
      const legacyUser = JSON.parse(legacyUserRaw) as AuthUser;
      if (isUserValidForScope(legacyUser, scope)) {
        window.localStorage.removeItem("user_session");
        window.localStorage.removeItem("session_login_time");
        window.localStorage.removeItem("session_expiry_time");
      }
    }
  } catch {
    // Abaikan JSON error legacy
  }
}

function hasSessionCookie(scope: AuthScope): boolean {
  if (typeof document === "undefined") return false;
  const cookieName = LOCAL_STORAGE_KEYS[scope].cookieName;
  return document.cookie
    .split(";")
    .some((part) => part.trim().startsWith(`${cookieName}=`));
}

async function persistServerSessionCookies(
  scope: AuthScope,
  session: StoredAuthSession,
  expiresAt?: string | null
): Promise<void> {
  try {
    await fetch("/api/auth/set-session", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        user: session.user,
        token: session.token,
        isAdmin: scope === "admin",
        loginTime: session.loginTime,
        expiryTime: session.expiryTime,
        expiresAt: expiresAt ?? new Date(session.expiryTime).toISOString(),
      }),
    });
  } catch (error) {
    console.error("Failed to set session cookie:", error);
  }
}

async function clearServerSessionCookies(scope: AuthScope): Promise<void> {
  try {
    await fetch("/api/auth/clear-session", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ isAdmin: scope === "admin" }),
    });
  } catch (error) {
    console.error("Failed to clear session cookie:", error);
  }
}

function emitLocalAuthChange(scope: AuthScope): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(LOCAL_AUTH_CHANGE_EVENT, { detail: { scope } }));
}

function broadcastLogoutEvent(scope: AuthScope, token: string | null): void {
  if (typeof window === "undefined") return;

  const payload: AuthSyncMessage = {
    type: "logout",
    scope,
    token,
    ts: Date.now(),
  };

  try {
    if (typeof BroadcastChannel !== "undefined") {
      const channel = new BroadcastChannel(AUTH_SYNC_CHANNEL_NAME);
      channel.postMessage(payload);
      channel.close();
    }
  } catch {
    // Abaikan jika browser membatasi BroadcastChannel
  }

  try {
    window.localStorage.setItem(AUTH_SYNC_STORAGE_KEY, JSON.stringify(payload));
    window.localStorage.removeItem(AUTH_SYNC_STORAGE_KEY);
  } catch {
    // Abaikan error storage
  }
}

function scheduleExpiredSessionCleanup(scope: AuthScope, expiredToken: string | null): void {
  if (typeof window === "undefined") return;
  removeTabSession(scope, true);

  window.setTimeout(() => {
    const keys = LOCAL_STORAGE_KEYS[scope];
    const localToken = window.localStorage.getItem(keys.token);
    if (!expiredToken || !localToken || localToken === expiredToken) {
      void clearServerSessionCookies(scope).finally(() => {
        if (!expiredToken || window.localStorage.getItem(keys.token) === expiredToken) {
          removeLocalSession(scope);
        }
      });
    }
    emitLocalAuthChange(scope);
  }, 0);
}

function resolveActiveSession(scope: AuthScope): StoredAuthSession | null {
  if (typeof window === "undefined") return null;

  const tabSession = readTabSession(scope);
  if (tabSession) {
    if (!Number.isFinite(tabSession.expiryTime) || Date.now() > tabSession.expiryTime) {
      scheduleExpiredSessionCleanup(scope, tabSession.token);
      return null;
    }
    return tabSession;
  }

  if (isTabMarkedLoggedOut(scope)) {
    return null;
  }

  const { session: fallbackSession, expired, expiredToken } = readLocalFallbackSession(scope);
  if (expired) {
    scheduleExpiredSessionCleanup(scope, expiredToken);
    return null;
  }

  if (fallbackSession) {
    // Snapshot ke sessionStorage tab ini agar login di tab lain tidak menimpa tab ini
    writeTabSession(scope, fallbackSession);
    return fallbackSession;
  }

  return null;
}

/**
 * Sinkronkan timestamp kedaluwarsa lokal dari respons server (/me).
 */
export function syncSessionExpiry(
  expiresAt?: string | null,
  scopeOrIsAdmin?: boolean | AuthScope
): void {
  if (typeof window === "undefined" || !expiresAt) return;
  const parsed = Date.parse(expiresAt);
  if (!Number.isFinite(parsed) || parsed <= 0) return;

  const scope = normalizeScope(scopeOrIsAdmin);
  const tabSession = readTabSession(scope);
  if (tabSession) {
    writeTabSession(scope, { ...tabSession, expiryTime: parsed });
  }

  const keys = LOCAL_STORAGE_KEYS[scope];
  const localToken = window.localStorage.getItem(keys.token);
  if (!tabSession || !localToken || localToken === tabSession.token) {
    window.localStorage.setItem(keys.expiryTime, String(parsed));
  }
}

/**
 * Set auth session di sessionStorage tab ini, localStorage terpisah per role, dan cookies.
 * Tidak menghapus sesi scope lain (sehingga tab Pelapor dan Admin dapat berjalan bersamaan).
 */
export async function setAuthSession(
  user: AuthUser,
  token: string,
  isAdmin: boolean = false,
  expiresAt?: string | null
) {
  if (typeof window === "undefined") return;

  const scope: AuthScope = isAdmin ? "admin" : "user";
  const now = Date.now();
  const expiryTime = resolveExpiryTimestamp(scope, expiresAt, !expiresAt);
  const sessionData: StoredAuthSession = {
    user,
    token,
    loginTime: now,
    expiryTime,
  };

  writeTabSession(scope, sessionData);
  writeLocalSession(scope, sessionData);
  emitLocalAuthChange(scope);

  await persistServerSessionCookies(scope, sessionData, expiresAt);
}

/**
 * Perbarui profil user pada sesi tab ini tanpa menimpa token/sesi akun lain di tab berbeda.
 */
export async function updateAuthSessionUser(
  user: AuthUser,
  isAdmin: boolean = false,
  expiresAt?: string | null
): Promise<void> {
  if (typeof window === "undefined") return;

  const scope: AuthScope = isAdmin ? "admin" : "user";
  const active = resolveActiveSession(scope);
  if (!active) return;

  const updated: StoredAuthSession = {
    ...active,
    user,
    expiryTime: expiresAt
      ? resolveExpiryTimestamp(scope, expiresAt, true)
      : active.expiryTime,
  };

  writeTabSession(scope, updated);
  emitLocalAuthChange(scope);

  const localToken = window.localStorage.getItem(LOCAL_STORAGE_KEYS[scope].token);
  if (!localToken || localToken === active.token) {
    writeLocalSession(scope, updated);
    await persistServerSessionCookies(scope, updated, expiresAt);
  }
}

/**
 * Clear auth session untuk scope tertentu (hanya menghapus localStorage & cookie jika token sama).
 */
export async function clearAuthSession(isAdmin: boolean = false) {
  if (typeof window === "undefined") return;

  const scope: AuthScope = isAdmin ? "admin" : "user";
  const tabSession = readTabSession(scope);
  const tabToken = tabSession?.token ?? null;
  const localToken = window.localStorage.getItem(LOCAL_STORAGE_KEYS[scope].token);

  removeTabSession(scope, true);
  emitLocalAuthChange(scope);

  const shouldClearShared = !tabToken || !localToken || localToken === tabToken;

  if (shouldClearShared) {
    // Hapus cookie server terlebih dahulu agar tidak terjadi race dengan tab lain yang memulihkan sesi
    await clearServerSessionCookies(scope);
    if (tabToken) {
      broadcastLogoutEvent(scope, tabToken);
    }
    removeLocalSession(scope);
  } else if (tabToken) {
    broadcastLogoutEvent(scope, tabToken);
  }
}

/**
 * Pastikan cookie middleware sesuai dengan sesi aktif di tab ini saat tab aktif kembali
 * atau saat tab lain dengan akun berbeda melakukan logout.
 */
export async function syncCurrentTabSessionCookie(
  scopeOrIsAdmin?: boolean | AuthScope
): Promise<void> {
  if (typeof window === "undefined") return;

  const scope = normalizeScope(scopeOrIsAdmin);
  const tabSession = readTabSession(scope);
  if (!tabSession) return;

  if (!Number.isFinite(tabSession.expiryTime) || Date.now() > tabSession.expiryTime) {
    return;
  }

  const localToken = window.localStorage.getItem(LOCAL_STORAGE_KEYS[scope].token);
  const cookiePresent = hasSessionCookie(scope);

  if (localToken !== tabSession.token || !cookiePresent) {
    writeLocalSession(scope, tabSession);
    await persistServerSessionCookies(scope, tabSession);
  }
}

export function subscribeAuthSessionSync(
  scope: AuthScope,
  onAuthChange: () => void,
  onSameTokenLogout?: () => void
): () => void {
  if (typeof window === "undefined") return () => {};

  const handleSyncPayload = (payload: Partial<AuthSyncMessage> | null) => {
    if (!payload || payload.type !== "logout" || payload.scope !== scope) return;

    const currentTabSession = readTabSession(scope);
    if (!currentTabSession) return;

    if (payload.token && currentTabSession.token === payload.token) {
      removeTabSession(scope, true);
      onAuthChange();
      onSameTokenLogout?.();
    } else if (!window.localStorage.getItem(LOCAL_STORAGE_KEYS[scope].token)) {
      // Tab lain dengan akun berbeda melakukan logout; pertahankan cookie untuk tab ini
      void syncCurrentTabSessionCookie(scope);
    }
  };

  let channel: BroadcastChannel | null = null;
  try {
    if (typeof BroadcastChannel !== "undefined") {
      channel = new BroadcastChannel(AUTH_SYNC_CHANNEL_NAME);
      channel.onmessage = (event: MessageEvent<Partial<AuthSyncMessage>>) => {
        handleSyncPayload(event.data ?? null);
      };
    }
  } catch {
    channel = null;
  }

  const handleStorage = (event: StorageEvent) => {
    if (event.key === AUTH_SYNC_STORAGE_KEY && event.newValue) {
      try {
        const parsed = JSON.parse(event.newValue) as Partial<AuthSyncMessage>;
        handleSyncPayload(parsed);
      } catch {
        // Abaikan payload tidak valid
      }
      return;
    }

    const tokenKey = LOCAL_STORAGE_KEYS[scope].token;
    if (event.key === tokenKey && event.newValue === null) {
      const currentTabSession = readTabSession(scope);
      if (currentTabSession && Date.now() <= currentTabSession.expiryTime) {
        // Jika localStorage untuk scope ini terhapus sementara tab ini masih aktif dengan sesi valid
        window.setTimeout(() => {
          if (
            readTabSession(scope)?.token === currentTabSession.token &&
            !window.localStorage.getItem(tokenKey)
          ) {
            void syncCurrentTabSessionCookie(scope);
          }
        }, 50);
      }
    }
  };

  const handleLocalChange = (event: Event) => {
    const customEvent = event as CustomEvent<{ scope?: AuthScope }>;
    if (!customEvent.detail?.scope || customEvent.detail.scope === scope) {
      onAuthChange();
    }
  };

  const handleFocusOrVisibility = () => {
    if (document.visibilityState === "hidden") return;
    void syncCurrentTabSessionCookie(scope);
  };

  window.addEventListener("storage", handleStorage);
  window.addEventListener(LOCAL_AUTH_CHANGE_EVENT, handleLocalChange);
  window.addEventListener("focus", handleFocusOrVisibility);
  document.addEventListener("visibilitychange", handleFocusOrVisibility);

  return () => {
    window.removeEventListener("storage", handleStorage);
    window.removeEventListener(LOCAL_AUTH_CHANGE_EVENT, handleLocalChange);
    window.removeEventListener("focus", handleFocusOrVisibility);
    document.removeEventListener("visibilitychange", handleFocusOrVisibility);
    if (channel) {
      try {
        channel.close();
      } catch {
        // ignore
      }
    }
  };
}

/**
 * Check apakah session untuk scope aktif sudah expired
 */
export function isSessionExpired(scopeOrIsAdmin?: boolean | AuthScope): boolean {
  if (typeof window === "undefined") return true;
  const scope = normalizeScope(scopeOrIsAdmin);

  const tabSession = readTabSession(scope);
  if (tabSession) {
    return !Number.isFinite(tabSession.expiryTime) || Date.now() > tabSession.expiryTime;
  }

  const { session, expired } = readLocalFallbackSession(scope);
  if (expired || !session) return true;
  return Date.now() > session.expiryTime;
}

/**
 * Get remaining session time dalam menit
 */
export function getSessionRemainingTime(scopeOrIsAdmin?: boolean | AuthScope): number {
  if (typeof window === "undefined") return 0;
  const scope = normalizeScope(scopeOrIsAdmin);
  const session = resolveActiveSession(scope);
  if (!session) return 0;

  const remainingMs = session.expiryTime - Date.now();
  return remainingMs > 0 ? Math.ceil(remainingMs / (60 * 1000)) : 0;
}

/**
 * Get current authenticated user (terisolasi per tab & scope)
 */
export function getCurrentAuthUser(scopeOrIsAdmin?: boolean | AuthScope): AuthUser | null {
  if (typeof window === "undefined") return null;
  const scope = normalizeScope(scopeOrIsAdmin);
  return resolveActiveSession(scope)?.user ?? null;
}

/**
 * Get auth token untuk tab/scope saat ini (user atau admin)
 */
export function getAuthToken(scopeOrIsAdmin?: boolean | AuthScope): string | null {
  if (typeof window === "undefined") return null;
  const scope = normalizeScope(scopeOrIsAdmin);
  return resolveActiveSession(scope)?.token ?? null;
}

/**
 * Check apakah user sudah authenticated pada scope yang sesuai
 */
export function isAuthenticated(scopeOrIsAdmin?: boolean | AuthScope): boolean {
  if (typeof window === "undefined") return false;
  const scope = normalizeScope(scopeOrIsAdmin);
  const session = resolveActiveSession(scope);
  return Boolean(session && session.token && isUserValidForScope(session.user, scope));
}

/**
 * Check apakah sesi admin pada tab ini aktif
 */
export function isAdmin(): boolean {
  if (typeof window === "undefined") return false;
  return isAuthenticated("admin");
}
