// Client API Helper untuk terhubung ke Backend Laravel

import {
  setAuthSession,
  clearAuthSession,
  getAuthToken,
  getCurrentAuthUser,
  updateAuthSessionUser,
} from './auth';
import { emitAdminNotificationSync } from './notificationEvents';
import {
  extractResponseErrorMessage,
  formatUserFriendlyError,
  safeFetch,
  type ErrorContext,
} from './networkError';

// [TEMP DISABLED - Original Localhost Config]
// const API_BASE_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000/api";
// const API_BASE_URL = process.env.NEXT_PUBLIC_API_URL || "http://10.201.5.148:8000";
const API_BASE_URL = process.env.NEXT_PUBLIC_API_URL || "/api-backend";

function getErrorMessage(
  error: unknown,
  fallback: string,
  context: ErrorContext = 'action'
): string {
  return formatUserFriendlyError(error, context, fallback);
}

export interface UserSession {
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

export interface AuthResponse {
  status: "success" | "error";
  message: string;
  email?: string;
  token?: string;
  expires_at?: string;
  user?: UserSession;
  redirect_to?: string;
  errors?: Record<string, string[]>;
}

export interface StatusLaporan {
  id_status: number;
  id_laporan: number;
  status_laporan: "Terkirim" | "Diverifikasi" | "Sedang Diverifikasi" | "Terverifikasi" | "Proses" | "Diproses" | "Selesai" | "Ditolak";
  tanggal_merubah: string;
}

export interface LaporanGroupMember {
  id_laporan: number;
  is_primary: boolean;
  nim?: string;
  nama_pelapor: string;
  tipe_user?: string | null;
  kategori_laporan?: string;
  deskripsi?: string;
  lokasi_kampus?: string | null;
  lokasi?: string;
  tanggal_buat?: string;
  tanggal_kejadian?: string;
  foto?: string | string[] | null;
  status_terkini?: string;
  pesan_tanggapan?: string;
  similarity_confidence?: number | null;
  similarity_reason?: string | null;
}

export interface LaporanGroupDetail {
  id: number;
  primary_laporan_id: number | null;
  total_laporan_count: number;
  unique_reporter_count: number;
  is_escalated: boolean;
  escalated_at?: string | null;
  similarity_confidence?: number | null;
  similarity_reason?: string | null;
  members: LaporanGroupMember[];
}

export interface LaporanItem {
  id_laporan: number;
  nim: string;
  nama_pelapor?: string;
  kategori_laporan: "Fasilitas" | "Kebersihan";
  deskripsi: string;
  tanggal_kejadian: string;
  tanggal_buat: string;
  tanggal_rubah?: string | null;
  lokasi_kampus?: string | null;
  lokasi: string;
  foto?: string | string[] | null;
  has_foto?: boolean;
  status_terkini: "Terkirim" | "Diverifikasi" | "Sedang Diverifikasi" | "Terverifikasi" | "Proses" | "Diproses" | "Selesai" | "Ditolak";
  riwayat_status: StatusLaporan[];
  pesan_tanggapan?: string | null;
  priority_score?: number;
  priority_level?: "kritis" | "tinggi" | "sedang" | "rendah";
  severity_level?: "berat" | "sedang" | "ringan";
  group_id?: number | null;
  is_grouped?: boolean;
  similar_count?: number;
  group_member_count?: number;
  group_unique_reporters?: number;
  group_primary_laporan_id?: number | null;
  is_group_escalated?: boolean;
  group_escalated_at?: string | null;
  group_member_ids?: number[];
  similarity_confidence?: number | null;
  similarity_reason?: string | null;
  group?: LaporanGroupDetail | null;
}

export interface LaporanResponse {
  status: "success" | "error";
  message?: string;
  data?: LaporanItem | LaporanItem[];
  total?: number;
  current_page?: number;
  last_page?: number;
  per_page?: number;
  not_modified?: boolean;
  etag?: string | null;
  errors?: Record<string, string[]>;
}

// ─── Auth API ───────────────────────────────────────────────────────────────

export const authApi = {
  async adminLogin(credentials: {
    username: string;
    password: string;
    jabatan: string;
  }): Promise<AuthResponse> {
    try {
      const response = await safeFetch(`${API_BASE_URL}/admin/login`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify(credentials),
      }, 'submit');

      const result = await response.json().catch(() => null);
      if (response.ok && result?.status === "success" && result.user && result.token) {
        await setAuthSession(result.user, result.token, true, result.expires_at);
        return result;
      }
      if (!response.ok || !result) {
        return {
          status: "error",
          message: extractResponseErrorMessage(response, result, 'submit', "Username atau kata sandi admin tidak valid."),
        };
      }
      return result;
    } catch (error: unknown) {
      return {
        status: "error",
        message: getErrorMessage(error, "Gagal masuk ke sistem. Periksa koneksi internet Anda dan coba lagi.", 'submit'),
      };
    }
  },

  async getAdminSession(): Promise<AuthResponse> {
    try {
      const token = getAuthToken(true);
      if (!token) return { status: "error", message: "Sesi admin tidak ditemukan." };

      const response = await safeFetch(`${API_BASE_URL}/admin/me`, {
        headers: { Accept: "application/json", Authorization: `Bearer ${token}` },
      }, 'load');
      const result = await response.json().catch(() => null);
      if (response.ok && result?.status === "success" && result.user) {
        await updateAuthSessionUser(result.user, true, result.expires_at);
        return result;
      }

      if (response.status === 401 || response.status === 403) {
        await clearAuthSession(true);
      }
      return {
        status: "error",
        message: extractResponseErrorMessage(response, result, 'load', "Gagal memeriksa sesi admin."),
      };
    } catch (error: unknown) {
      return { status: "error", message: getErrorMessage(error, "Gagal memeriksa sesi admin.", 'load') };
    }
  },

  async adminLogout(): Promise<void> {
    try {
      const token = getAuthToken(true);
      if (token) {
        await fetch(`${API_BASE_URL}/admin/logout`, {
          method: "POST",
          headers: { Accept: "application/json", Authorization: `Bearer ${token}` },
        });
      }
    } catch {
    } finally {
      await clearAuthSession(true);
    }
  },

  async changeAdminPassword(data: {
    current_password: string;
    password: string;
    password_confirmation: string;
  }): Promise<AuthResponse> {
    try {
      const token = typeof window !== "undefined" ? getAuthToken(true) : null;
      const response = await safeFetch(`${API_BASE_URL}/admin/password`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify(data),
      }, 'submit');
      const result = await response.json().catch(() => null);
      if (!response.ok || !result) {
        return {
          status: "error",
          message: extractResponseErrorMessage(response, result, 'submit', "Gagal mengubah kata sandi."),
          errors: result?.errors,
        };
      }
      return result;
    } catch (error: unknown) {
      return { status: "error", message: getErrorMessage(error, "Gagal mengubah kata sandi.", 'submit') };
    }
  },

  async updateAdminProfile(data: { nama: string }): Promise<AuthResponse> {
    try {
      const token = typeof window !== "undefined" ? getAuthToken(true) : null;
      const response = await safeFetch(`${API_BASE_URL}/admin/profile`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify(data),
      }, 'submit');
      const result = await response.json().catch(() => null);
      if (!response.ok || !result) {
        return {
          status: "error",
          message: extractResponseErrorMessage(response, result, 'submit', "Gagal memperbarui profil admin."),
          errors: result?.errors,
        };
      }
      return result;
    } catch (error: unknown) {
      return { status: "error", message: getErrorMessage(error, "Gagal memperbarui profil admin.", 'submit') };
    }
  },

  async requestAdminEmailChange(new_email: string): Promise<AuthResponse> {
    const token = typeof window !== "undefined" ? getAuthToken(true) : null;
    return this.authenticatedRequest("/admin/email-change/request", { new_email }, token, "Gagal meminta kode verifikasi email admin.");
  },

  async confirmAdminEmailChange(code: string): Promise<AuthResponse> {
    const token = typeof window !== "undefined" ? getAuthToken(true) : null;
    return this.authenticatedRequest("/admin/email-change/confirm", { code }, token, "Gagal memverifikasi email admin.");
  },

  async register(data: {
    tipe_user: "mahasiswa" | "karyawan";
    nomor_identitas: string;
    nama: string;
    email: string;
    no_handphone: string;
    password: string;
    password_confirmation: string;
  }): Promise<AuthResponse> {
    try {
      const response = await safeFetch(`${API_BASE_URL}/register`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify(data),
      }, 'submit');

      const result = await response.json().catch(() => null);
      if (response.ok && result?.status === "success" && result.user && result.token) {
        await setAuthSession(result.user, result.token, false, result.expires_at);
        return result;
      }
      if (!response.ok || !result) {
        return {
          status: "error",
          message: extractResponseErrorMessage(response, result, 'submit', "Pendaftaran belum dapat diproses. Silakan coba lagi."),
          errors: result?.errors,
        };
      }
      return result;
    } catch (error: unknown) {
      return {
        status: "error",
        message: getErrorMessage(error, "Gagal mendaftar. Periksa koneksi internet Anda dan coba lagi.", 'submit'),
      };
    }
  },

  async login(credentials: {
    identifier: string;
    password: string;
    role?: "mahasiswa" | "karyawan" | "semua";
  }): Promise<AuthResponse> {
    try {
      const response = await safeFetch(`${API_BASE_URL}/login`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify(credentials),
      }, 'submit');

      const result = await response.json().catch(() => null);
      if (response.ok && result?.status === "success" && result.user && result.token) {
        await setAuthSession(result.user, result.token, false, result.expires_at);
        return result;
      }
      if (!response.ok || !result) {
        return {
          status: "error",
          message: extractResponseErrorMessage(response, result, 'submit', "Gagal masuk. Periksa kembali data login Anda."),
        };
      }
      return result;
    } catch (error: unknown) {
      return {
        status: "error",
        message: getErrorMessage(error, "Gagal masuk ke sistem. Periksa koneksi internet Anda dan coba lagi.", 'submit'),
      };
    }
  },

  async requestUserPasswordReset(email: string): Promise<AuthResponse> {
    return this.postAuth("/password/forgot", { email }, "Gagal meminta kode reset.");
  },

  async resetUserPassword(data: {
    email: string;
    code: string;
    password: string;
    password_confirmation: string;
  }): Promise<AuthResponse> {
    return this.postAuth("/password/reset", data, "Gagal mereset kata sandi.");
  },

  async requestAdminPasswordReset(data: { username: string; jabatan: string }): Promise<AuthResponse> {
    return this.postAuth("/admin/password/forgot", data, "Gagal meminta kode reset admin.");
  },

  async resetAdminPassword(data: {
    username: string;
    jabatan: string;
    code: string;
    password: string;
    password_confirmation: string;
  }): Promise<AuthResponse> {
    return this.postAuth("/admin/password/reset", data, "Gagal mereset kata sandi admin.");
  },

  async getUserSession(): Promise<AuthResponse> {
    try {
      const token = typeof window !== "undefined" ? getAuthToken(false) : null;
      if (!token) return { status: "error", message: "Sesi pengguna tidak ditemukan." };

      const response = await safeFetch(`${API_BASE_URL}/profile/me`, {
        headers: { Accept: "application/json", Authorization: `Bearer ${token}` },
      }, 'load');
      const result = await response.json().catch(() => null);
      if (response.ok && result?.status === "success" && result.user) {
        await updateAuthSessionUser(result.user, false, result.expires_at);
        return result;
      }
      if (response.status === 401 || response.status === 403) {
        await clearAuthSession(false);
      }
      return {
        status: "error",
        message: extractResponseErrorMessage(response, result, 'load', "Gagal memeriksa sesi pengguna."),
      };
    } catch (error: unknown) {
      return { status: "error", message: getErrorMessage(error, "Gagal memeriksa sesi pengguna.", 'load') };
    }
  },

  async updateUserProfile(data: {
    nama?: string;
    no_handphone?: string;
    email?: string;
  }): Promise<AuthResponse> {
    try {
      const token = typeof window !== "undefined" ? getAuthToken(false) : null;
      const response = await safeFetch(`${API_BASE_URL}/profile`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify(data),
      }, 'submit');
      const result = await response.json().catch(() => null);
      if (!response.ok || !result) {
        return {
          status: "error",
          message: extractResponseErrorMessage(response, result, 'submit', "Gagal memperbarui profil pengguna."),
          errors: result?.errors,
        };
      }
      return result;
    } catch (error: unknown) {
      return { status: "error", message: getErrorMessage(error, "Gagal memperbarui profil pengguna.", 'submit') };
    }
  },

  async changeUserPassword(data: {
    current_password: string;
    password: string;
    password_confirmation: string;
  }): Promise<AuthResponse> {
    try {
      const token = typeof window !== "undefined" ? getAuthToken(false) : null;
      const response = await safeFetch(`${API_BASE_URL}/profile/password`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify(data),
      }, 'submit');
      const result = await response.json().catch(() => null);
      if (!response.ok || !result) {
        return {
          status: "error",
          message: extractResponseErrorMessage(response, result, 'submit', "Gagal mengubah kata sandi."),
          errors: result?.errors,
        };
      }
      return result;
    } catch (error: unknown) {
      return { status: "error", message: getErrorMessage(error, "Gagal mengubah kata sandi.", 'submit') };
    }
  },

  async requestUserEmailChange(new_email: string): Promise<AuthResponse> {
    const token = typeof window !== "undefined" ? getAuthToken(false) : null;
    return this.authenticatedRequest("/profile/email-change/request", { new_email }, token, "Gagal meminta kode verifikasi email.");
  },

  async confirmUserEmailChange(code: string): Promise<AuthResponse> {
    const token = typeof window !== "undefined" ? getAuthToken(false) : null;
    return this.authenticatedRequest("/profile/email-change/confirm", { code }, token, "Gagal memverifikasi email.");
  },

  async logout(): Promise<void> {
    try {
      const token = typeof window !== "undefined" ? getAuthToken(false) : null;
      await fetch(`${API_BASE_URL}/logout`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
      });
    } catch {
      // Ignore error on logout network fail
    } finally {
      await clearAuthSession(false);
    }
  },

  getCurrentUser(): UserSession | null {
    if (typeof window === "undefined") return null;
    return getCurrentAuthUser();
  },

  async postAuth(path: string, data: Record<string, string>, fallback: string): Promise<AuthResponse> {
    try {
      const response = await safeFetch(`${API_BASE_URL}${path}`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify(data),
      }, 'submit');
      const result = await response.json().catch(() => null);
      if (!response.ok || !result) {
        return {
          status: "error",
          message: extractResponseErrorMessage(response, result, 'submit', fallback),
          errors: result?.errors,
        };
      }
      return result;
    } catch (error: unknown) {
      return { status: "error", message: getErrorMessage(error, fallback, 'submit') };
    }
  },

  async authenticatedRequest(
    path: string,
    data: Record<string, string>,
    token: string | null,
    fallback: string,
  ): Promise<AuthResponse> {
    try {
      const response = await safeFetch(`${API_BASE_URL}${path}`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify(data),
      }, 'action');
      const result = await response.json().catch(() => null);
      if (!response.ok || !result) {
        return {
          status: "error",
          message: extractResponseErrorMessage(response, result, 'action', fallback),
          errors: result?.errors,
        };
      }
      return result;
    } catch (error: unknown) {
      return { status: "error", message: getErrorMessage(error, fallback, 'action') };
    }
  },
};

// ─── Laporan API ─────────────────────────────────────────────────────────────

function getAuthHeaders(isAdmin = false) {
  const token = typeof window !== "undefined"
    ? getAuthToken(isAdmin)
    : null;
  return {
    "Content-Type": "application/json",
    Accept: "application/json",
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };
}

export const laporanApi = {
  /** Ambil semua laporan milik user berdasarkan NIM dengan opsi pagination & conditional ETag */
  async getAll(
    nim: string,
    params?: { page?: number; per_page?: number; include_foto?: boolean; ifNoneMatch?: string | null }
  ): Promise<LaporanResponse> {
    try {
      const searchParams = new URLSearchParams();
      searchParams.set("nim", nim);
      if (params?.page) searchParams.set("page", String(params.page));
      if (params?.per_page) searchParams.set("per_page", String(params.per_page));
      if (params?.include_foto === false) searchParams.set("include_foto", "0");

      const headers: Record<string, string> = {
        ...getAuthHeaders(),
        ...(params?.ifNoneMatch ? { "If-None-Match": params.ifNoneMatch } : {}),
      };

      const res = await safeFetch(
        `${API_BASE_URL}/laporan?${searchParams.toString()}`,
        {
          method: "GET",
          headers,
          cache: "no-store",
        },
        'load'
      );

      if (res.status === 304) {
        return {
          status: "success",
          not_modified: true,
          etag: res.headers.get("ETag") ?? params?.ifNoneMatch ?? null,
        };
      }

      const result = await res.json().catch(() => null);

      if (!res.ok) {
        return {
          status: "error",
          message: extractResponseErrorMessage(res, result, 'load', "Gagal memuat data laporan. Silakan coba lagi."),
        };
      }

      if (!result) {
        return {
          status: "error",
          message: "Gagal memuat data laporan. Silakan coba lagi.",
        };
      }

      return {
        ...result,
        etag: res.headers.get("ETag"),
      };
    } catch (error: unknown) {
      return {
        status: "error",
        message: getErrorMessage(error, "Gagal memuat data. Periksa koneksi internet Anda dan coba lagi.", 'load'),
      };
    }
  },

  /** Ambil detail satu laporan */
  async getById(id: number): Promise<LaporanResponse> {
    try {
      const res = await safeFetch(
        `${API_BASE_URL}/laporan/${id}`,
        {
          headers: getAuthHeaders(),
          cache: "no-store",
        },
        'load'
      );
      const result = await res.json().catch(() => null);
      if (!res.ok || !result) {
        return {
          status: "error",
          message: extractResponseErrorMessage(res, result, 'load', "Gagal memuat detail laporan. Silakan coba lagi."),
        };
      }
      return result;
    } catch (error: unknown) {
      return { status: "error", message: getErrorMessage(error, "Gagal memuat detail laporan.", 'load') };
    }
  },

  /** Buat laporan baru */
  async create(data: {
    nim: string;
    kategori_laporan: string;
    deskripsi: string;
    tanggal_kejadian: string;
    lokasi_kampus: string;
    lokasi: string;
    foto?: string;
  }): Promise<LaporanResponse> {
    try {
      const res = await safeFetch(
        `${API_BASE_URL}/laporan`,
        {
          method: "POST",
          headers: getAuthHeaders(),
          body: JSON.stringify(data),
        },
        'submit'
      );
      const result = await res.json().catch(() => null);
      if (!res.ok || !result) {
        return {
          status: "error",
          message: extractResponseErrorMessage(res, result, 'submit', "Gagal mengirim laporan. Silakan coba lagi."),
          errors: result?.errors,
        };
      }
      if (result?.status === "success") {
        emitAdminNotificationSync("laporan_baru");
      }
      return result;
    } catch (error: unknown) {
      return { status: "error", message: getErrorMessage(error, "Gagal mengirim laporan.", 'submit') };
    }
  },

  /** Update / Rubah laporan (hanya jika status Terkirim) */
  async update(
    id: number,
    data: Partial<{
      kategori_laporan: string;
      deskripsi: string;
      tanggal_kejadian: string;
      lokasi_kampus: string;
      lokasi: string;
      foto: string;
    }>
  ): Promise<LaporanResponse> {
    try {
      const res = await safeFetch(
        `${API_BASE_URL}/laporan/${id}`,
        {
          method: "PUT",
          headers: getAuthHeaders(),
          body: JSON.stringify(data),
        },
        'submit'
      );
      const result = await res.json().catch(() => null);
      if (!res.ok || !result) {
        return {
          status: "error",
          message: extractResponseErrorMessage(res, result, 'submit', "Gagal memperbarui laporan. Silakan coba lagi."),
          errors: result?.errors,
        };
      }
      if (result?.status === "success") {
        emitAdminNotificationSync("revisi_laporan");
      }
      return result;
    } catch (error: unknown) {
      return { status: "error", message: getErrorMessage(error, "Gagal memperbarui laporan.", 'submit') };
    }
  },

  /** Hapus laporan (hanya jika status Terkirim) */
  async delete(id: number): Promise<LaporanResponse> {
    try {
      const res = await safeFetch(
        `${API_BASE_URL}/laporan/${id}`,
        {
          method: "DELETE",
          headers: getAuthHeaders(),
        },
        'action'
      );
      const result = await res.json().catch(() => null);
      if (!res.ok || !result) {
        return {
          status: "error",
          message: extractResponseErrorMessage(res, result, 'action', "Gagal menghapus laporan. Silakan coba lagi."),
        };
      }
      return result;
    } catch (error: unknown) {
      return { status: "error", message: getErrorMessage(error, "Gagal menghapus laporan.", 'action') };
    }
  },
};

// ─── Admin Laporan API ──────────────────────────────────────────────────────

export const adminLaporanApi = {
  /** Mengambil seluruh laporan untuk halaman admin dengan opsi pagination, grouping, prioritas & kontrol kolom foto */
  async getAll(params?: {
    page?: number;
    per_page?: number;
    include_foto?: boolean;
    grouped?: boolean;
    include_grouping?: boolean;
    include_priority?: boolean;
  }) {
    const searchParams = new URLSearchParams();
    if (params?.page) searchParams.set("page", String(params.page));
    if (params?.per_page) searchParams.set("per_page", String(params.per_page));
    if (params?.include_foto === false) searchParams.set("include_foto", "0");
    if (params?.grouped === true) searchParams.set("grouped", "1");
    if (params?.include_grouping === false) searchParams.set("include_grouping", "0");
    if (params?.include_grouping === true) searchParams.set("include_grouping", "1");
    if (params?.include_priority === false) searchParams.set("include_priority", "0");
    if (params?.include_priority === true) searchParams.set("include_priority", "1");

    const query = searchParams.toString() ? `?${searchParams.toString()}` : "";
    const response = await safeFetch(`${API_BASE_URL}/admin/laporan${query}`, {
      method: "GET",
      headers: getAuthHeaders(true),
      cache: "no-store",
    }, 'load');

    const result = await response.json().catch(() => null);

    if (!response.ok) {
      throw new Error(
        extractResponseErrorMessage(response, result, 'load', "Gagal memuat data laporan. Silakan coba lagi.")
      );
    }

    // Mendukung respons Laravel berbentuk { data: [...] }
    // maupun array laporan secara langsung.
    return Array.isArray(result) ? result : result?.data ?? [];
  },

  /** Mengambil detail lengkap satu laporan admin (termasuk kolom foto) secara on-demand */
  async getById(
    id: number,
    params?: { include_grouping?: boolean; include_priority?: boolean }
  ): Promise<LaporanItem | null> {
    const searchParams = new URLSearchParams();
    if (params?.include_grouping === false) searchParams.set("include_grouping", "0");
    if (params?.include_priority === false) searchParams.set("include_priority", "0");
    const query = searchParams.toString() ? `?${searchParams.toString()}` : "";

    const response = await safeFetch(`${API_BASE_URL}/admin/laporan/${id}${query}`, {
      method: "GET",
      headers: getAuthHeaders(true),
      cache: "no-store",
    }, 'load');

    const result = await response.json().catch(() => null);

    if (!response.ok) {
      const error = new Error(
        extractResponseErrorMessage(response, result, 'load', "Gagal memuat detail laporan. Silakan coba lagi.")
      ) as Error & { status?: number };
      error.status = response.status;
      throw error;
    }

    return (result?.data ?? null) as LaporanItem | null;
  },

  /** Mengambil laporan untuk halaman admin beserta metadata pagination */
  async getAllWithPagination(params?: { page?: number; per_page?: number; include_foto?: boolean }) {
    const searchParams = new URLSearchParams();
    if (params?.page) searchParams.set("page", String(params.page));
    if (params?.per_page) searchParams.set("per_page", String(params.per_page));
    if (params?.include_foto === false) searchParams.set("include_foto", "0");

    const query = searchParams.toString() ? `?${searchParams.toString()}` : "";
    const response = await safeFetch(`${API_BASE_URL}/admin/laporan${query}`, {
      method: "GET",
      headers: getAuthHeaders(true),
      cache: "no-store",
    }, 'load');

    const result = await response.json().catch(() => null);

    if (!response.ok) {
      throw new Error(
        extractResponseErrorMessage(response, result, 'load', "Gagal memuat data laporan. Silakan coba lagi.")
      );
    }

    const items = Array.isArray(result) ? result : result?.data ?? [];
    return {
      data: items as LaporanItem[],
      total: result?.total ?? items.length,
      current_page: result?.current_page ?? (params?.page || 1),
      last_page: result?.last_page ?? 1,
      per_page: result?.per_page ?? (params?.per_page || 20),
    };
  },

  /** Mengambil daftar ID laporan yang sudah pernah dibaca admin (tersimpan di database) */
  async getSeenReportIds(): Promise<number[]> {
    const response = await safeFetch(`${API_BASE_URL}/admin/laporan/seen`, {
      method: "GET",
      headers: getAuthHeaders(true),
      cache: "no-store",
    }, 'load');

    const result = await response.json().catch(() => null);
    if (!response.ok || !Array.isArray(result?.data)) {
      return [];
    }

    return result.data
      .map((id: unknown) => Number(id))
      .filter((num: number) => Number.isFinite(num) && num > 0);
  },

  /** Menandai laporan sebagai sudah dibaca oleh admin saat ini di database */
  async markReportSeen(id: number): Promise<void> {
    if (!Number.isFinite(id) || id <= 0) return;
    await safeFetch(`${API_BASE_URL}/admin/laporan/${id}/seen`, {
      method: "POST",
      headers: getAuthHeaders(true),
    }, 'action');
  },

  /** Mengubah status laporan dan menyimpan tanggapan admin */
  async updateStatus(
    id: number,
    status: string,
    pesan_tanggapan?: string
  ) {
    const response = await safeFetch(
      `${API_BASE_URL}/admin/laporan/${id}/status`,
      {
        method: "PATCH",
        headers: getAuthHeaders(true),
        body: JSON.stringify({
          status_laporan: status,
          pesan_tanggapan: pesan_tanggapan ?? "",
        }),
      },
      'submit'
    );

    const result = await response.json().catch(() => null);

    if (!response.ok) {
      throw new Error(
        extractResponseErrorMessage(response, result, 'submit', "Gagal menyimpan pembaruan status. Silakan coba lagi.")
      );
    }

    emitAdminNotificationSync("status_updated");
    return result;
  },

  /** Memindahkan laporan ke kategori/unit lain (BPS <-> BLU) jika pelapor salah memilih kategori */
  async transferKategori(
    id: number,
    kategori_laporan: "Fasilitas" | "Kebersihan",
    catatan_pemindahan?: string
  ) {
    const response = await safeFetch(
      `${API_BASE_URL}/admin/laporan/${id}/kategori`,
      {
        method: "PATCH",
        headers: getAuthHeaders(true),
        body: JSON.stringify({
          kategori_laporan,
          catatan_pemindahan: catatan_pemindahan?.trim() || undefined,
        }),
      },
      'action'
    );

    const result = await response.json().catch(() => null);

    if (!response.ok) {
      throw new Error(
        extractResponseErrorMessage(response, result, 'action', "Gagal memindahkan laporan. Silakan coba lagi.")
      );
    }

    emitAdminNotificationSync("kategori_transferred");
    return result;
  },

  /** Menghapus laporan berstatus Ditolak oleh admin sesuai cakupan unit & kampus */
  async deleteReport(id: number) {
    const response = await safeFetch(
      `${API_BASE_URL}/admin/laporan/${id}`,
      {
        method: "DELETE",
        headers: getAuthHeaders(true),
      },
      'action'
    );

    const result = await response.json().catch(() => null);

    if (!response.ok) {
      throw new Error(
        extractResponseErrorMessage(response, result, 'action', "Gagal menghapus laporan. Silakan coba lagi.")
      );
    }

    emitAdminNotificationSync("laporan_deleted");
    return result;
  },

  /** Mengambil data rekap & analitik laporan untuk admin */
  async getRekap(params?: { bulan?: string; tahun?: string; limit_terbaru?: number }) {
    const searchParams = new URLSearchParams();
    if (params?.bulan) searchParams.set("bulan", params.bulan);
    else if (params?.tahun) searchParams.set("tahun", params.tahun);
    if (params?.limit_terbaru) searchParams.set("limit_terbaru", String(params.limit_terbaru));

    const url = `${API_BASE_URL}/admin/rekap${searchParams.toString() ? "?" + searchParams.toString() : ""}`;
    const response = await safeFetch(url, {
      method: "GET",
      headers: getAuthHeaders(true),
      cache: "no-store",
    }, 'load');

    const result = await response.json().catch(() => null);

    if (!response.ok) {
      throw new Error(
        extractResponseErrorMessage(response, result, 'load', "Gagal memuat data rekap. Silakan coba lagi.")
      );
    }

    return result?.data ?? null;
  },
};

// ─── Admin Notification API ──────────────────────────────────────────────────

export interface AdminNotificationItem {
  id: number;
  id_laporan: number;
  kode_laporan: string;
  jenis_aktivitas: "laporan_baru" | "revisi_laporan" | string;
  label_aktivitas: string;
  judul: string;
  pesan: string;
  nama_pelapor: string;
  nim_pelapor?: string | null;
  kategori_laporan?: string | null;
  lokasi_kampus?: string | null;
  lokasi?: string | null;
  tanggal_kejadian?: string | null;
  is_read: boolean;
  read_at?: string | null;
  created_at?: string | null;
}

export interface AdminNotificationsFetchResult {
  not_modified: boolean;
  etag?: string | null;
  unread_count: number;
  visible_count?: number;
  latest_id: number;
  server_time?: string;
  data: AdminNotificationItem[];
}

export const adminNotificationApi = {
  /** Mengambil daftar notifikasi admin dengan ETag (304) untuk pembaruan real-time ringan */
  async getList(params?: {
    limit?: number;
    unread_only?: boolean;
    timezone?: string;
    etag?: string | null;
    signal?: AbortSignal;
  }): Promise<AdminNotificationsFetchResult> {
    const searchParams = new URLSearchParams();
    if (params?.limit) searchParams.set("limit", String(params.limit));
    if (params?.unread_only) searchParams.set("unread_only", "1");

    const resolvedTimezone =
      params?.timezone ||
      (typeof Intl !== "undefined"
        ? Intl.DateTimeFormat().resolvedOptions().timeZone
        : undefined);
    if (resolvedTimezone) {
      searchParams.set("tz", resolvedTimezone);
    }

    const query = searchParams.toString() ? `?${searchParams.toString()}` : "";
    const headers: Record<string, string> = {
      ...getAuthHeaders(true),
      ...(params?.etag ? { "If-None-Match": params.etag } : {}),
    };

    const response = await safeFetch(
      `${API_BASE_URL}/admin/notifications${query}`,
      {
        method: "GET",
        headers,
        cache: "no-store",
        signal: params?.signal,
      },
      "load"
    );

    if (response.status === 304) {
      return {
        not_modified: true,
        etag: response.headers.get("ETag") || params?.etag || null,
        unread_count: 0,
        latest_id: 0,
        data: [],
      };
    }

    const result = await response.json().catch(() => null);

    if (!response.ok) {
      throw new Error(
        extractResponseErrorMessage(
          response,
          result,
          "load",
          "Gagal memuat notifikasi admin."
        )
      );
    }

    return {
      not_modified: false,
      etag: response.headers.get("ETag"),
      unread_count: Number(result?.unread_count ?? 0),
      visible_count:
        result?.visible_count !== undefined
          ? Number(result.visible_count)
          : Array.isArray(result?.data)
            ? result.data.length
            : 0,
      latest_id: Number(result?.latest_id ?? 0),
      server_time: result?.server_time,
      data: Array.isArray(result?.data) ? result.data : [],
    };
  },

  /** Menandai satu notifikasi sebagai sudah dibaca */
  async markAsRead(id: number): Promise<{
    unread_count: number;
    data?: AdminNotificationItem;
  }> {
    const response = await safeFetch(
      `${API_BASE_URL}/admin/notifications/${id}/read`,
      {
        method: "PATCH",
        headers: getAuthHeaders(true),
      },
      "action"
    );

    const result = await response.json().catch(() => null);

    if (!response.ok) {
      throw new Error(
        extractResponseErrorMessage(
          response,
          result,
          "action",
          "Gagal menandai notifikasi sebagai dibaca."
        )
      );
    }

    emitAdminNotificationSync("read_updated");
    return {
      unread_count: Number(result?.unread_count ?? 0),
      data: result?.data,
    };
  },

  /** Menandai seluruh notifikasi admin saat ini sebagai sudah dibaca */
  async markAllAsRead(): Promise<{ unread_count: number; updated_count: number }> {
    const response = await safeFetch(
      `${API_BASE_URL}/admin/notifications/read-all`,
      {
        method: "PATCH",
        headers: getAuthHeaders(true),
      },
      "action"
    );

    const result = await response.json().catch(() => null);

    if (!response.ok) {
      throw new Error(
        extractResponseErrorMessage(
          response,
          result,
          "action",
          "Gagal menandai seluruh notifikasi sebagai dibaca."
        )
      );
    }

    emitAdminNotificationSync("read_updated");
    return {
      unread_count: Number(result?.unread_count ?? 0),
      updated_count: Number(result?.updated_count ?? 0),
    };
  },
};

// ─── Admin Severity Keywords API ────────────────────────────────────────────

export type SeverityKeywordType = "keyword" | "safety_flag" | "injection";

export interface SeverityKeywordItem {
  id: number;
  type: SeverityKeywordType;
  category: "fasilitas" | "kebersihan" | string | null;
  severity: "berat" | "sedang" | null;
  group_key: string | null;
  term: string;
  is_regex: boolean;
  is_active: boolean;
  created_at?: string;
  updated_at?: string;
}

export interface SeverityKeywordCounts {
  keyword: number;
  safety_flag: number;
  injection: number;
  total: number;
  active_total: number;
}

export interface SeverityKeywordPayload {
  type: SeverityKeywordType;
  category?: "fasilitas" | "kebersihan" | null;
  severity?: "berat" | "sedang" | null;
  group_key?: string | null;
  term: string;
  is_regex?: boolean;
  is_active?: boolean;
}

export const severityKeywordApi = {
  async getList(params?: {
    type?: SeverityKeywordType;
    category?: string;
    severity?: string;
    group_key?: string;
    is_active?: boolean;
    search?: string;
    signal?: AbortSignal;
  }): Promise<{
    data: SeverityKeywordItem[];
    counts: SeverityKeywordCounts;
  }> {
    const searchParams = new URLSearchParams();
    if (params?.type) searchParams.set("type", params.type);
    if (params?.category) searchParams.set("category", params.category);
    if (params?.severity) searchParams.set("severity", params.severity);
    if (params?.group_key) searchParams.set("group_key", params.group_key);
    if (params?.is_active !== undefined) {
      searchParams.set("is_active", String(params.is_active));
    }
    if (params?.search) searchParams.set("search", params.search);

    const qs = searchParams.toString();
    const response = await safeFetch(
      `${API_BASE_URL}/admin/priority/severity-keywords${qs ? `?${qs}` : ""}`,
      {
        method: "GET",
        headers: getAuthHeaders(true),
        cache: "no-store",
        signal: params?.signal,
      },
      "load"
    );

    const result = await response.json().catch(() => null);
    if (!response.ok) {
      throw new Error(
        extractResponseErrorMessage(
          response,
          result,
          "load",
          "Gagal memuat daftar kata kunci keparahan."
        )
      );
    }

    return {
      data: Array.isArray(result?.data) ? result.data : [],
      counts: result?.counts ?? {
        keyword: 0,
        safety_flag: 0,
        injection: 0,
        total: 0,
        active_total: 0,
      },
    };
  },

  async create(payload: SeverityKeywordPayload): Promise<{
    message: string;
    data: SeverityKeywordItem;
    counts: SeverityKeywordCounts;
  }> {
    const response = await safeFetch(
      `${API_BASE_URL}/admin/priority/severity-keywords`,
      {
        method: "POST",
        headers: getAuthHeaders(true),
        body: JSON.stringify(payload),
      },
      "submit"
    );

    const result = await response.json().catch(() => null);
    if (!response.ok || !result?.data) {
      throw new Error(
        extractResponseErrorMessage(
          response,
          result,
          "submit",
          "Gagal menambahkan aturan kata kunci."
        )
      );
    }

    return {
      message: result.message || "Aturan kata kunci berhasil ditambahkan.",
      data: result.data,
      counts: result.counts,
    };
  },

  async update(
    id: number,
    payload: SeverityKeywordPayload
  ): Promise<{
    message: string;
    data: SeverityKeywordItem;
    counts: SeverityKeywordCounts;
  }> {
    const response = await safeFetch(
      `${API_BASE_URL}/admin/priority/severity-keywords/${id}`,
      {
        method: "PUT",
        headers: getAuthHeaders(true),
        body: JSON.stringify(payload),
      },
      "submit"
    );

    const result = await response.json().catch(() => null);
    if (!response.ok || !result?.data) {
      throw new Error(
        extractResponseErrorMessage(
          response,
          result,
          "submit",
          "Gagal memperbarui aturan kata kunci."
        )
      );
    }

    return {
      message: result.message || "Aturan kata kunci berhasil diperbarui.",
      data: result.data,
      counts: result.counts,
    };
  },

  async toggle(id: number): Promise<{
    message: string;
    data: SeverityKeywordItem;
    counts: SeverityKeywordCounts;
  }> {
    const response = await safeFetch(
      `${API_BASE_URL}/admin/priority/severity-keywords/${id}/toggle`,
      {
        method: "PATCH",
        headers: getAuthHeaders(true),
      },
      "action"
    );

    const result = await response.json().catch(() => null);
    if (!response.ok || !result?.data) {
      throw new Error(
        extractResponseErrorMessage(
          response,
          result,
          "action",
          "Gagal mengubah status aturan kata kunci."
        )
      );
    }

    return {
      message: result.message || "Status aturan kata kunci diperbarui.",
      data: result.data,
      counts: result.counts,
    };
  },

  async remove(id: number): Promise<{
    message: string;
    counts: SeverityKeywordCounts;
  }> {
    const response = await safeFetch(
      `${API_BASE_URL}/admin/priority/severity-keywords/${id}`,
      {
        method: "DELETE",
        headers: getAuthHeaders(true),
      },
      "action"
    );

    const result = await response.json().catch(() => null);
    if (!response.ok) {
      throw new Error(
        extractResponseErrorMessage(
          response,
          result,
          "action",
          "Gagal menghapus aturan kata kunci."
        )
      );
    }

    return {
      message: result?.message || "Aturan kata kunci berhasil dihapus.",
      counts: result?.counts,
    };
  },
};
