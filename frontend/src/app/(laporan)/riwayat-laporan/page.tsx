"use client";

import React, { useState, useEffect, useCallback, useMemo, useRef } from "react";
import Link from "next/link";
import Sidebar from "@/components/Sidebar";
import ImagePreviewModal from "@/components/ImagePreviewModal";
import { NetworkErrorAlert } from "@/components/NetworkErrorAlert";
import { laporanApi, type LaporanItem } from "@/lib/api";
import { formatUserFriendlyError, isOffline } from "@/lib/networkError";
import { useAuthProtection } from "@/lib/useAuth";
import {
  getFotoList,
  getFotoUrl as getBaseFotoUrl,
  getThumbnailFotoUrl,
} from "@/lib/laporanPhoto";
import {
  isArchivedLaporanStatus,
  normalizeLaporanStatus,
  type StatusLaporanTerkini,
} from "@/lib/laporanStatus";
import { subscribeAdminNotificationSync } from "@/lib/notificationEvents";
import { useBodyScrollLock } from "@/hooks/useBodyScrollLock";
import { useRouter } from "next/navigation";
import {
  Search,
  FileText,
  Clock,
  CheckCircle2,
  XCircle,
  ChevronDown,
  RefreshCw,
  Loader2,
  Paperclip,
  X,
  MapPin,
  Edit3,
  AlertCircle,
  ZoomIn,
  Menu,
  User,
} from "lucide-react";

const STATUS_OPTIONS: StatusLaporanTerkini[] = ["Selesai", "Ditolak"];

// Helper Format Tanggal
function formatTanggalLong(dateStr: string | null | undefined): string {
  if (!dateStr) return "-";
  try {
    return new Date(dateStr).toLocaleDateString("id-ID", {
      day: "2-digit",
      month: "long",
      year: "numeric",
    });
  } catch {
    return dateStr;
  }
}

function formatTanggalTime(dateStr: string | null | undefined): string {
  if (!dateStr) return "-";
  try {
    const d = new Date(dateStr);
    if (Number.isNaN(d.getTime())) return dateStr;
    const dateFormatted = d.toLocaleDateString("id-ID", {
      day: "2-digit",
      month: "short",
      year: "numeric",
    });
    const timeFormatted = d
      .toLocaleTimeString("id-ID", {
        hour: "2-digit",
        minute: "2-digit",
      })
      .replace(".", ":");
    return `${dateFormatted}, ${timeFormatted}`;
  } catch {
    return dateStr;
  }
}

// Helper Normalisasi URL Foto
function resolveFotoUrl(rawFoto: string): string {
  const trimmed = rawFoto.trim();
  if (!trimmed || trimmed.startsWith("blob:")) return "";
  if (/^(https?:|data:image\/)/i.test(trimmed)) {
    return trimmed;
  }
  if (/^\/?storage\//i.test(trimmed)) {
    return getBaseFotoUrl(trimmed);
  }
  // [TEMP DISABLED - Original Localhost Config]
  // const apiBase = (
  //   process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000/api"
  // ).replace(/\/api\/?$/, "");
  const apiBase = (
    process.env.NEXT_PUBLIC_API_URL || "/api-backend"
  ).replace(/\/api\/?$/, "");
  return `${apiBase}/storage/${trimmed.replace(/^\/+/, "")}`;
}

function hasBlobFoto(foto?: string | string[] | null): boolean {
  if (!foto) return false;
  if (Array.isArray(foto)) {
    return foto.some((item) => typeof item === "string" && item.startsWith("blob:"));
  }
  return typeof foto === "string" && foto.includes("blob:");
}

function getStatusBadgeStyle(status: StatusLaporanTerkini): {
  badge: string;
  dot: string;
} {
  switch (status) {
    case "Terkirim":
      return {
        badge: "bg-blue-50 text-blue-700 border-blue-200",
        dot: "bg-blue-500",
      };
    case "Diproses":
      return {
        badge: "bg-amber-50 text-amber-700 border-amber-200",
        dot: "bg-amber-500",
      };
    case "Selesai":
      return {
        badge: "bg-emerald-50 text-emerald-700 border-emerald-200",
        dot: "bg-emerald-600",
      };
    case "Ditolak":
      return {
        badge: "bg-[#F2E6E7] text-[#6E0D14] border-[#D8B4B7]",
        dot: "bg-[#6E0D14]",
      };
  }
}

export default function UserRiwayatLaporanPage() {
  const router = useRouter();
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const { isLoading: authLoading, user: authUser } = useAuthProtection();

  const nim = authUser?.nim || authUser?.nomor_identitas || "";
  const nama = authUser?.nama ?? "Pengguna";
  const role =
    authUser?.role ||
    (authUser?.tipe_user === "karyawan" ? "Karyawan" : "Mahasiswa");

  const [laporanList, setLaporanList] = useState<LaporanItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [fetchError, setFetchError] = useState("");
  const [searchTerm, setSearchTerm] = useState("");
  const [filterStatus, setFilterStatus] = useState("Semua");
  const [filterKategori, setFilterKategori] = useState("Semua");
  const [currentPage, setCurrentPage] = useState(1);
  const itemsPerPage = 15;

  // State Modal Detail & Pratinjau Foto
  const [selectedDetail, setSelectedDetail] = useState<LaporanItem | null>(null);
  const [previewGallery, setPreviewGallery] = useState<{
    images: string[];
    index: number;
  } | null>(null);

  useBodyScrollLock(Boolean(selectedDetail));

  useEffect(() => {
    if (!selectedDetail || previewGallery !== null) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setSelectedDetail(null);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [selectedDetail, previewGallery]);

  // Daftar URL foto valid untuk laporan yang dibuka di modal detail
  const selectedFotoList = useMemo(() => {
    if (!selectedDetail) return [];
    return getFotoList(
      selectedDetail.foto as string | string[] | null | undefined
    )
      .map(resolveFotoUrl)
      .filter((url) => url.length > 0);
  }, [selectedDetail]);

  const lastEtagRef = useRef<string | null>(null);
  const photoCacheRef = useRef<
    Record<number, { foto: string | string[] | null; updatedKey: string }>
  >({});
  const [loadingFotoId, setLoadingFotoId] = useState<number | null>(null);

  const ensureDetailFotoLoaded = useCallback(
    async (item: LaporanItem): Promise<string | string[] | null> => {
      if (item.foto != null) {
        return item.foto;
      }
      if (!item.has_foto) {
        return null;
      }

      const updatedKey = String(item.tanggal_rubah ?? item.tanggal_buat ?? "");
      const cached = photoCacheRef.current[item.id_laporan];
      if (cached && cached.updatedKey === updatedKey) {
        setLaporanList((prev) =>
          prev.map((row) =>
            row.id_laporan === item.id_laporan
              ? { ...row, foto: cached.foto }
              : row
          )
        );
        setSelectedDetail((prev) =>
          prev && prev.id_laporan === item.id_laporan
            ? { ...prev, foto: cached.foto }
            : prev
        );
        return cached.foto;
      }

      setLoadingFotoId(item.id_laporan);
      try {
        const res = await laporanApi.getById(item.id_laporan);
        if (res.status === "success" && res.data) {
          const loadedFoto = (res.data as LaporanItem).foto ?? null;
          photoCacheRef.current[item.id_laporan] = {
            foto: loadedFoto,
            updatedKey,
          };
          setLaporanList((prev) =>
            prev.map((row) =>
              row.id_laporan === item.id_laporan
                ? { ...row, foto: loadedFoto }
                : row
            )
          );
          setSelectedDetail((prev) =>
            prev && prev.id_laporan === item.id_laporan
              ? { ...prev, foto: loadedFoto }
              : prev
          );
          return loadedFoto;
        }
        return null;
      } catch {
        return null;
      } finally {
        setLoadingFotoId((current) =>
          current === item.id_laporan ? null : current
        );
      }
    },
    []
  );

  const handleOpenDetail = useCallback(
    (lap: LaporanItem) => {
      setSelectedDetail(lap);
      void ensureDetailFotoLoaded(lap);
    },
    [ensureDetailFotoLoaded]
  );

  useEffect(() => {
    if (!selectedDetail || selectedDetail.foto != null || !selectedDetail.has_foto) {
      return;
    }
    void ensureDetailFotoLoaded(selectedDetail);
  }, [selectedDetail, ensureDetailFotoLoaded]);

  // ── Ambil Data Backend (mendukung silent ETag polling agar sinkronisasi status tampil real-time) ──
  const fetchLaporan = useCallback(async (silent = false, bypassEtag = false) => {
    if (silent && isOffline()) {
      return;
    }

    if (!silent) {
      setLoading(true);
      setFetchError("");
    }

    try {
      if (!nim) {
        if (!silent) {
          setLaporanList([]);
        }
        return;
      }

      const res = await laporanApi.getAll(nim, {
        include_foto: false,
        ifNoneMatch: silent && !bypassEtag ? lastEtagRef.current : undefined,
      });

      if (res.not_modified) {
        if (res.etag) {
          lastEtagRef.current = res.etag;
        }
        return;
      }

      if (res.etag) {
        lastEtagRef.current = res.etag;
      }

      if (res.status === "success" && Array.isArray(res.data)) {
        const sortedData = (res.data as LaporanItem[])
          .map((item) => {
            const updatedKey = String(
              item.tanggal_rubah ?? item.tanggal_buat ?? ""
            );
            const cached = photoCacheRef.current[item.id_laporan];
            if (item.foto != null) {
              photoCacheRef.current[item.id_laporan] = {
                foto: item.foto,
                updatedKey,
              };
              return item;
            }
            if (cached && cached.updatedKey === updatedKey) {
              return { ...item, foto: cached.foto };
            }
            if (cached && cached.updatedKey !== updatedKey) {
              delete photoCacheRef.current[item.id_laporan];
            }
            return item;
          })
          .sort((a, b) => b.id_laporan - a.id_laporan);
        setLaporanList(sortedData);
        setSelectedDetail((prev) => {
          if (!prev) return null;
          const found = sortedData.find(
            (item) => item.id_laporan === prev.id_laporan
          );
          if (!found || !isArchivedLaporanStatus(found.status_terkini)) {
            return null;
          }
          return found;
        });
      } else if (!silent) {
        setFetchError(
          formatUserFriendlyError(
            res.message,
            "load",
            "Gagal memuat data laporan. Silakan coba lagi."
          )
        );
      }
    } catch (error) {
      if (!silent) {
        setFetchError(
          formatUserFriendlyError(
            error,
            "load",
            "Gagal memuat data laporan. Silakan coba lagi."
          )
        );
      }
    } finally {
      if (!silent) {
        setLoading(false);
      }
    }
  }, [nim]);

  useEffect(() => {
    if (authLoading) return;
    let active = true;
    Promise.resolve().then(() => {
      if (active) {
        void fetchLaporan(false);
      }
    });
    return () => {
      active = false;
    };
  }, [authLoading, fetchLaporan]);

  useEffect(() => {
    if (authLoading || !nim) return;

    let intervalId: number | null = null;

    const stopPolling = () => {
      if (intervalId !== null) {
        window.clearInterval(intervalId);
        intervalId = null;
      }
    };

    const startPolling = () => {
      if (document.visibilityState !== "visible") return;
      stopPolling();
      intervalId = window.setInterval(() => {
        if (document.visibilityState !== "visible") {
          stopPolling();
          return;
        }
        void fetchLaporan(true);
      }, 15000);
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        void fetchLaporan(true);
        startPolling();
      } else {
        stopPolling();
      }
    };

    const handleFocus = () => {
      if (document.visibilityState === "visible") {
        void fetchLaporan(true);
        startPolling();
      }
    };

    const unsubscribeSync = subscribeAdminNotificationSync((reason) => {
      if (reason === "read_updated") return;
      if (document.visibilityState === "visible") {
        void fetchLaporan(true, true);
      }
    });

    startPolling();
    window.addEventListener("focus", handleFocus);
    document.addEventListener("visibilitychange", handleVisibilityChange);

    return () => {
      stopPolling();
      unsubscribeSync();
      window.removeEventListener("focus", handleFocus);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [authLoading, nim, fetchLaporan]);

  // Reset ke halaman 1 jika filter berubah
  useEffect(() => {
    const timer = window.setTimeout(() => setCurrentPage(1), 0);
    return () => window.clearTimeout(timer);
  }, [searchTerm, filterStatus, filterKategori]);

  // ── Pemisahan Dinamis: Riwayat Laporan hanya menampilkan arsip Selesai & Ditolak ──
  const archivedLaporanList = useMemo(
    () =>
      laporanList.filter((item) =>
        isArchivedLaporanStatus(item.status_terkini)
      ),
    [laporanList]
  );

  // ── Hitung KPI Arsip ──
  const totalRiwayat = archivedLaporanList.length;
  const selesaiCount = archivedLaporanList.filter(
    (l) => normalizeLaporanStatus(l.status_terkini) === "Selesai"
  ).length;
  const ditolakCount = archivedLaporanList.filter(
    (l) => normalizeLaporanStatus(l.status_terkini) === "Ditolak"
  ).length;

  // ── Filter Data ──
  const filteredList = archivedLaporanList.filter((item) => {
    const searchLow = searchTerm.toLowerCase();
    const matchesSearch =
      searchTerm === "" ||
      (item.deskripsi && item.deskripsi.toLowerCase().includes(searchLow)) ||
      (item.lokasi && item.lokasi.toLowerCase().includes(searchLow)) ||
      String(item.id_laporan).includes(searchLow);

    const normalizedItemStatus = normalizeLaporanStatus(item.status_terkini);
    const matchesStatus =
      filterStatus === "Semua" ||
      normalizedItemStatus === normalizeLaporanStatus(filterStatus);
    const matchesKategori =
      filterKategori === "Semua" || item.kategori_laporan === filterKategori;

    return matchesSearch && matchesStatus && matchesKategori;
  });

  const totalPages = Math.ceil(filteredList.length / itemsPerPage) || 1;
  const safeCurrentPage = Math.min(currentPage, totalPages);
  const paginatedData = filteredList.slice(
    (safeCurrentPage - 1) * itemsPerPage,
    safeCurrentPage * itemsPerPage
  );

  const renderStatusBadge = (rawStatus?: string | null) => {
    const status = normalizeLaporanStatus(rawStatus);
    const style = getStatusBadgeStyle(status);

    return (
      <span
        className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold border whitespace-nowrap ${style.badge}`}
      >
        <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${style.dot}`} />
        {status}
      </span>
    );
  };

  const handleGoToUbahPengajuan = (idLaporan: number) => {
    setSelectedDetail(null);
    router.push(`/ubah-pengajuan?id=${idLaporan}`);
  };

  if (authLoading) {
    return (
      <div className="flex h-[100dvh] md:h-screen w-full items-center justify-center bg-[#FAFAFA]">
        <div className="flex flex-col items-center gap-3 rounded-2xl border border-[#D8CECF] bg-white px-8 py-6">
          <Loader2 className="w-8 h-8 animate-spin text-[#6E0D14]" />
          <p className="text-[#4A4243] text-sm font-semibold">
            Memeriksa autentikasi...
          </p>
        </div>
      </div>
    );
  }

  const stepsProgres: { key: StatusLaporanTerkini; label: string; num: number }[] = [
    { key: "Terkirim", label: "Terkirim", num: 1 },
    { key: "Diproses", label: "Diproses", num: 2 },
    { key: "Selesai", label: "Selesai", num: 3 },
  ];

  const selectedStatus = selectedDetail
    ? normalizeLaporanStatus(selectedDetail.status_terkini)
    : "Terkirim";

  const hasActiveFilter = Boolean(
    searchTerm || filterStatus !== "Semua" || filterKategori !== "Semua"
  );

  return (
    <div className="flex h-[100dvh] md:h-screen w-full overflow-hidden bg-[#FAFAFA] font-sans antialiased text-[#1A1415]">
      <Sidebar
        activeMenu="riwayat-laporan"
        setActiveMenu={(menu: string) => {
          if (menu === "buat-laporan") router.push("/buat-laporan");
          if (menu === "ubah-pengajuan") router.push("/ubah-pengajuan");
          if (menu === "lihat-status") router.push("/lihat-status");
        }}
        isOpenMobile={isSidebarOpen}
        onCloseMobile={() => setIsSidebarOpen(false)}
      />

      <div className="flex min-w-0 flex-1 flex-col overflow-hidden bg-[#FAFAFA]">
        {/* A. Sticky Navbar — Solid Deep Maroon */}
        <header className="sticky top-0 z-30 shrink-0 -mb-px h-16 bg-[#6E0D14] text-white">
          <div className="mx-auto flex h-full w-full max-w-6xl items-center justify-between gap-3 px-4 sm:px-6 lg:px-8">
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={() => setIsSidebarOpen(true)}
                aria-label="Buka menu navigasi"
                className="md:hidden flex items-center justify-center w-10 h-10 -ml-2 rounded-xl text-white hover:bg-white/10 active:bg-white/15 transition-colors shrink-0 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-white/80"
              >
                <Menu className="w-6 h-6 stroke-[2]" />
              </button>
              <h1 className="text-[19px] sm:text-xl font-bold tracking-tight text-white truncate">
                Riwayat Laporan
              </h1>
            </div>

            <Link
              href="/profile"
              aria-label="Profil pengguna"
              title={`${nama} (${role})`}
              className="w-10 h-10 rounded-full bg-white text-[#6E0D14] hover:bg-[#F2E6E7] transition-colors flex items-center justify-center shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-[#6E0D14]"
            >
              <User className="w-5 h-5 stroke-[2]" />
            </Link>
          </div>
        </header>

        <main
          className={`relative flex-1 overflow-x-hidden bg-[#FAFAFA] pb-[max(1.5rem,env(safe-area-inset-bottom))] ${
            selectedDetail ? "overflow-y-hidden" : "overflow-y-auto"
          }`}
        >
          {/* Hero / Header Extension — Latar Deep Maroon di balik Stat Cards & bagian atas Kartu Daftar */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 top-0 h-[196px] sm:h-[212px] bg-[#6E0D14] overflow-hidden"
          >
            <div className="absolute -top-6 right-14 sm:right-24 w-24 h-24 border border-white/10" />
            <div className="absolute -top-10 right-2 w-20 h-32 border border-white/10" />
            <div className="absolute top-16 -right-6 w-48 h-40 border border-white/10" />
            <div className="absolute top-24 right-14 w-24 h-24 border border-white/[0.08]" />
          </div>

          <div className="relative z-10 mx-auto max-w-6xl px-4 pt-3.5 sm:px-6 sm:pt-4 lg:px-8 space-y-4">
            {fetchError && (
              <NetworkErrorAlert
                message={fetchError}
                onRetry={() => void fetchLaporan()}
                retrying={loading}
                onDismiss={() => setFetchError("")}
              />
            )}

            {/* B. 3 KARTU STATISTIK SEJAJAR (grid-cols-3 gap-3) */}
            <section aria-label="Ringkasan Riwayat Laporan">
              <div className="grid grid-cols-3 gap-3 sm:gap-4">
                {/* 1. Total Riwayat */}
                <div className="rounded-xl border border-[#D8CECF] bg-white px-2.5 py-3.5 sm:px-4 sm:py-4 flex flex-col items-center justify-center text-center">
                  <div className="mb-2 flex h-9 w-9 items-center justify-center rounded-xl bg-[#F2E6E7] text-[#6E0D14] border border-[#E5CECF]">
                    <FileText className="h-4 w-4 stroke-[2]" />
                  </div>
                  <span className="text-xl sm:text-2xl font-extrabold text-[#1A1415] leading-none tabular-nums">
                    {totalRiwayat}
                  </span>
                  <span className="mt-1.5 text-[11px] sm:text-xs font-medium text-[#4A4243] truncate max-w-full">
                    Total Riwayat
                  </span>
                </div>

                {/* 2. Selesai */}
                <div className="rounded-xl border border-[#D8CECF] bg-white px-2.5 py-3.5 sm:px-4 sm:py-4 flex flex-col items-center justify-center text-center">
                  <div className="mb-2 flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700 border border-emerald-200">
                    <CheckCircle2 className="h-4 w-4 stroke-[2]" />
                  </div>
                  <span className="text-xl sm:text-2xl font-extrabold text-emerald-700 leading-none tabular-nums">
                    {selesaiCount}
                  </span>
                  <span className="mt-1.5 text-[11px] sm:text-xs font-medium text-[#4A4243] truncate max-w-full">
                    Selesai
                  </span>
                </div>

                {/* 3. Ditolak */}
                <div className="rounded-xl border border-[#D8CECF] bg-white px-2.5 py-3.5 sm:px-4 sm:py-4 flex flex-col items-center justify-center text-center">
                  <div className="mb-2 flex h-9 w-9 items-center justify-center rounded-xl bg-[#F2E6E7] text-[#6E0D14] border border-[#E5CECF]">
                    <XCircle className="h-4 w-4 stroke-[2]" />
                  </div>
                  <span className="text-xl sm:text-2xl font-extrabold text-[#6E0D14] leading-none tabular-nums">
                    {ditolakCount}
                  </span>
                  <span className="mt-1.5 text-[11px] sm:text-xs font-medium text-[#4A4243] truncate max-w-full">
                    Ditolak
                  </span>
                </div>
              </div>
            </section>

            {/* C. KARTU UTAMA DAFTAR RIWAYAT LAPORAN */}
            <section
              aria-label="Filter dan Daftar Laporan"
              className="min-w-0 w-full overflow-hidden rounded-2xl border border-[#D8CECF] bg-white"
            >
              {/* Header Kartu + Search & Filter */}
              <div className="p-4 sm:p-5 space-y-3.5 border-b border-[#E5DCDE]">
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <h2 className="text-base sm:text-lg font-extrabold tracking-tight text-[#1A1415] leading-snug">
                      Daftar Riwayat Laporan
                    </h2>
                    <p className="mt-0.5 text-xs sm:text-[13px] text-[#4A4243]">
                      {filteredList.length} laporan ditemukan
                    </p>
                  </div>

                  <div className="flex items-center gap-2.5 shrink-0">
                    {hasActiveFilter && (
                      <button
                        type="button"
                        onClick={() => {
                          setSearchTerm("");
                          setFilterStatus("Semua");
                          setFilterKategori("Semua");
                          setCurrentPage(1);
                        }}
                        className="text-xs font-semibold text-[#6E0D14] hover:underline cursor-pointer"
                      >
                        Reset Filter
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => void fetchLaporan(false)}
                      disabled={loading}
                      aria-label="Muat ulang data"
                      title="Muat ulang data"
                      className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#9C8284] bg-white text-[#1A1415] transition-colors hover:border-[#6E0D14] hover:bg-[#F6ECEC] hover:text-[#6E0D14] disabled:opacity-50 cursor-pointer"
                    >
                      <RefreshCw
                        className={`h-4 w-4 ${loading ? "animate-spin" : ""}`}
                      />
                    </button>
                  </div>
                </div>

                {/* Search & Filter 2 Kolom */}
                <div className="space-y-3">
                  <div className="relative">
                    <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#7A6B6C]" />
                    <input
                      type="text"
                      value={searchTerm}
                      onChange={(e) => setSearchTerm(e.target.value)}
                      placeholder="Cari ID, lokasi, atau deskripsi..."
                      className="h-11 w-full rounded-xl border border-[#B59FA1] bg-white pl-10 pr-4 text-sm text-[#1A1415] placeholder:text-[#7A6B6C] outline-none transition-colors focus:border-[#6E0D14] focus:ring-2 focus:ring-[#6E0D14]/15"
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div className="relative">
                      <select
                        aria-label="Filter status"
                        value={filterStatus}
                        onChange={(e) => setFilterStatus(e.target.value)}
                        className="h-11 w-full min-w-0 appearance-none rounded-xl border border-[#B59FA1] bg-white pl-3.5 pr-9 text-sm font-medium text-[#1A1415] outline-none transition-colors focus:border-[#6E0D14] focus:ring-2 focus:ring-[#6E0D14]/15 cursor-pointer"
                      >
                        <option value="Semua">Semua Status</option>
                        {STATUS_OPTIONS.map((st) => (
                          <option key={st} value={st}>
                            {st}
                          </option>
                        ))}
                      </select>
                      <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#4A4243]" />
                    </div>

                    <div className="relative">
                      <select
                        aria-label="Filter kategori"
                        value={filterKategori}
                        onChange={(e) => setFilterKategori(e.target.value)}
                        className="h-11 w-full min-w-0 appearance-none rounded-xl border border-[#B59FA1] bg-white pl-3.5 pr-9 text-sm font-medium text-[#1A1415] outline-none transition-colors focus:border-[#6E0D14] focus:ring-2 focus:ring-[#6E0D14]/15 cursor-pointer"
                      >
                        <option value="Semua">Semua Kategori</option>
                        <option value="Fasilitas">Fasilitas</option>
                        <option value="Kebersihan">Kebersihan</option>
                      </select>
                      <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#4A4243]" />
                    </div>
                  </div>
                </div>
              </div>

              {/* Header Pembatas LAPORAN */}
              <div className="border-b border-[#E5DCDE] bg-[#FAFAFA] px-4 py-2.5 sm:px-5">
                <h3 className="text-[11px] font-bold uppercase tracking-[0.14em] text-[#6E6566]">
                  LAPORAN
                </h3>
              </div>

              {/* Daftar Item Laporan */}
              {loading ? (
                <div className="py-12 text-center text-xs sm:text-sm text-[#4A4243]">
                  <Loader2 className="mx-auto mb-2.5 h-6 w-6 animate-spin text-[#6E0D14]" />
                  Memuat riwayat laporan...
                </div>
              ) : paginatedData.length === 0 ? (
                <div className="px-4 py-12 text-center text-xs sm:text-sm text-[#4A4243]">
                  {archivedLaporanList.length === 0
                    ? "Belum ada riwayat laporan yang selesai atau ditolak."
                    : "Tidak ada riwayat laporan yang sesuai pencarian atau filter."}
                </div>
              ) : (
                <div className="divide-y divide-gray-200">
                  {paginatedData.map((lap) => {
                    const statusNorm = normalizeLaporanStatus(lap.status_terkini);
                    const statusStyle = getStatusBadgeStyle(statusNorm);

                    return (
                      <div
                        key={lap.id_laporan}
                        role="button"
                        tabIndex={0}
                        onClick={() => handleOpenDetail(lap)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault();
                            handleOpenDetail(lap);
                          }
                        }}
                        className="flex items-center justify-between gap-3 sm:gap-4 bg-white px-4 py-4 sm:px-5 transition-colors hover:bg-[#FAF6F6] active:bg-[#F6ECEC]/70 cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#6E0D14]"
                      >
                        {/* Kiri: Lokasi + Deskripsi + Tanggal & Pill Kategori */}
                        <div className="min-w-0 flex-1 space-y-1">
                          <p className="flex items-center gap-1.5 min-w-0 text-[13.5px] sm:text-sm font-bold text-[#1A1415]">
                            <MapPin className="h-4 w-4 shrink-0 text-[#6E0D14] stroke-[2]" />
                            <span className="truncate">{lap.lokasi || "-"}</span>
                          </p>
                          <p className="text-xs sm:text-[13px] text-[#4A4243] line-clamp-1">
                            {lap.deskripsi || "-"}
                          </p>
                          <div className="pt-1 flex flex-wrap items-center gap-2 text-xs text-[#4A4243]">
                            <span className="font-medium text-[#4A4243] tabular-nums">
                              {lap.tanggal_kejadian || "-"}
                            </span>
                            <span aria-hidden="true" className="text-[#9C8284]">
                              •
                            </span>
                            <span className="inline-flex items-center rounded-md border border-[#E5CECF] bg-[#F2E6E7] px-2.5 py-0.5 text-[11px] font-semibold text-[#6E0D14]">
                              {lap.kategori_laporan}
                            </span>
                          </div>
                        </div>

                        {/* Kanan: Pill Badge Status */}
                        <div className="shrink-0">
                          <span
                            className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold whitespace-nowrap ${statusStyle.badge}`}
                          >
                            <span
                              className={`h-1.5 w-1.5 rounded-full shrink-0 ${statusStyle.dot}`}
                            />
                            <span>{statusNorm}</span>
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Pagination */}
              <div className="px-3 md:px-4 py-3 bg-slate-50/50 border-t border-slate-100 flex flex-col sm:flex-row items-center justify-between gap-2.5 sm:gap-3 text-xs text-slate-500">
                <p>
                  Menampilkan{" "}
                  {paginatedData.length > 0
                    ? (safeCurrentPage - 1) * itemsPerPage + 1
                    : 0}{" "}
                  - {Math.min(safeCurrentPage * itemsPerPage, filteredList.length)}{" "}
                  dari {filteredList.length} riwayat laporan
                </p>

                <div className="flex flex-wrap items-center justify-center gap-1.5 sm:gap-1">
                  <button
                    onClick={() =>
                      setCurrentPage((p) =>
                        Math.max(Math.min(p, totalPages) - 1, 1)
                      )
                    }
                    disabled={safeCurrentPage === 1}
                    className="min-h-[36px] sm:min-h-0 px-3 py-1.5 rounded-lg bg-white border border-slate-200 text-slate-700 font-medium hover:bg-slate-50 disabled:opacity-40 transition-colors cursor-pointer"
                  >
                    Sebelumnya
                  </button>
                  {Array.from({ length: totalPages }, (_, i) => i + 1).map(
                    (p) => (
                      <button
                        key={p}
                        onClick={() => setCurrentPage(p)}
                        className={`min-h-[36px] min-w-[36px] sm:min-h-0 sm:min-w-0 sm:w-7 sm:h-7 rounded-lg font-bold transition-colors cursor-pointer ${
                          safeCurrentPage === p
                            ? "bg-[#7A0C0C] text-white"
                            : "bg-white border border-slate-200 text-slate-700 hover:bg-slate-50"
                        }`}
                      >
                        {p}
                      </button>
                    )
                  )}
                  <button
                    onClick={() =>
                      setCurrentPage((p) =>
                        Math.min(Math.min(p, totalPages) + 1, totalPages)
                      )
                    }
                    disabled={safeCurrentPage === totalPages}
                    className="min-h-[36px] sm:min-h-0 px-3 py-1.5 rounded-lg bg-white border border-slate-200 text-slate-700 font-medium hover:bg-slate-50 disabled:opacity-40 transition-colors cursor-pointer"
                  >
                    Berikutnya
                  </button>
                </div>
              </div>
            </section>
          </div>
        </main>
      </div>

      {/* ════════════════════════════════════════════════════════════════════
          MODAL POP-UP DETAIL LAPORAN
      ════════════════════════════════════════════════════════════════════ */}
      {selectedDetail && (
        <div
          onClick={() => setSelectedDetail(null)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-2.5 sm:p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="relative w-full max-w-2xl bg-white rounded-2xl sm:rounded-3xl shadow-2xl overflow-hidden max-h-[90dvh] sm:max-h-[90vh] flex flex-col border border-slate-100"
          >
            {/* Header Modal */}
            <div className="px-4 py-3.5 sm:px-6 sm:py-4 border-b border-slate-100 flex items-center justify-between gap-2 bg-slate-50/50 shrink-0">
              <div className="min-w-0">
                <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">
                  DETAIL LAPORAN #{selectedDetail.id_laporan}
                </p>
                <h2 className="text-sm sm:text-base font-extrabold text-slate-900 mt-0.5 truncate">
                  Informasi Laporan
                </h2>
              </div>
              <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
                {renderStatusBadge(selectedDetail.status_terkini)}
                <button
                  type="button"
                  onClick={() => setSelectedDetail(null)}
                  aria-label="Tutup detail laporan"
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-slate-100 text-slate-600 transition-colors hover:bg-slate-200 hover:text-slate-900 cursor-pointer"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
            </div>

            {/* Isi Konten Scrollable */}
            <div className="p-4 sm:p-6 overflow-y-auto overscroll-contain space-y-5 sm:space-y-6 text-xs sm:text-sm">
              {/* Grid Info Utama */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <p className="text-xs text-slate-400 font-medium mb-1">
                    Kategori
                  </p>
                  <p className="font-bold text-slate-800">
                    {selectedDetail.kategori_laporan || "-"}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-slate-400 font-medium mb-1">
                    Tanggal Kejadian
                  </p>
                  <p className="font-bold text-slate-800">
                    {formatTanggalLong(selectedDetail.tanggal_kejadian)}
                  </p>
                </div>
                <div className="sm:col-span-2">
                  <p className="text-xs text-slate-400 font-medium mb-1">
                    Lokasi
                  </p>
                  <p className="font-bold text-slate-800 flex items-center gap-1">
                    <MapPin className="w-4 h-4 text-red-600 shrink-0" />
                    <span>{selectedDetail.lokasi || "-"}</span>
                  </p>
                </div>
              </div>

              {/* Deskripsi */}
              <div>
                <p className="text-xs text-slate-400 font-medium mb-1.5">
                  Deskripsi
                </p>
                <div className="bg-slate-50 p-3.5 rounded-2xl border border-slate-200/60 text-slate-700 text-xs sm:text-sm leading-relaxed">
                  {selectedDetail.deskripsi}
                </div>
              </div>

              {/* Foto Pendukung */}
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <p className="text-xs text-slate-400 font-medium">
                    Foto Pendukung
                    {selectedFotoList.length > 1
                      ? ` (${selectedFotoList.length} foto)`
                      : ""}
                  </p>
                </div>

                {loadingFotoId === selectedDetail.id_laporan &&
                selectedFotoList.length === 0 ? (
                  <div className="p-4 bg-slate-50 border border-slate-200 rounded-2xl text-slate-500 text-xs flex items-center gap-2">
                    <Loader2 className="w-4 h-4 animate-spin text-[#7A0C0C]" />
                    <span>Memuat foto pendukung...</span>
                  </div>
                ) : selectedFotoList.length > 0 ? (
                  <div
                    className={`grid gap-3 ${
                      selectedFotoList.length > 1
                        ? "grid-cols-1 sm:grid-cols-2"
                        : "grid-cols-1"
                    }`}
                  >
                    {selectedFotoList.map((fotoUrl, idx) => (
                      <div
                        key={`${selectedDetail.id_laporan}-foto-${idx}`}
                        className="relative rounded-2xl overflow-hidden border border-slate-200 bg-slate-50/70 p-2"
                      >
                        <button
                          type="button"
                          onClick={() =>
                            setPreviewGallery({ images: selectedFotoList, index: idx })
                          }
                          className="block w-full relative group cursor-zoom-in focus:outline-none"
                          title="Klik untuk memperbesar foto"
                        >
                          <img
                            src={getThumbnailFotoUrl(fotoUrl, 640)}
                            alt={`Foto pendukung laporan ${idx + 1}`}
                            loading="lazy"
                            decoding="async"
                            className="w-full max-h-60 object-contain rounded-xl transition-opacity group-hover:opacity-90"
                            onError={(e) => {
                              const parentBtn = e.currentTarget.parentElement;
                              if (parentBtn) {
                                parentBtn.style.display = "none";
                                const fallbackElem =
                                  parentBtn.nextElementSibling as HTMLElement;
                                if (fallbackElem) fallbackElem.style.display = "flex";
                              }
                            }}
                          />
                          <span className="absolute bottom-2.5 right-2.5 bg-black/75 text-white text-[10px] font-semibold px-2.5 py-1 rounded-lg opacity-0 group-hover:opacity-100 transition-opacity inline-flex items-center gap-1">
                            <ZoomIn className="w-3 h-3" />
                            <span>Perbesar</span>
                          </span>
                        </button>

                        {/* Tampilan Fallback Rapi di Tengah */}
                        <div className="hidden w-full flex-col items-center justify-center py-6 px-4 text-center gap-2 rounded-xl border border-dashed border-slate-200 bg-white">
                          <div className="w-10 h-10 rounded-full bg-slate-100 flex items-center justify-center border border-slate-200">
                            <Paperclip className="w-5 h-5 text-slate-400" />
                          </div>
                          <p className="text-xs font-semibold text-slate-600">
                            Gambar tidak dapat dimuat
                          </p>
                          {!fotoUrl.startsWith("data:") && (
                            <a
                              href={fotoUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-[11px] text-[#7A0C0C] font-bold hover:underline"
                            >
                              Buka Tautan Foto Asli ↗
                            </a>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                ) : hasBlobFoto(
                    selectedDetail.foto as string | string[] | null | undefined
                  ) ? (
                  <div className="p-3 bg-amber-50 border border-amber-200 rounded-2xl text-amber-700 text-xs">
                    Foto pada laporan ini gagal tersimpan ke server saat
                    pengajuan awal.
                  </div>
                ) : (
                  <div className="p-3 bg-slate-50 border border-slate-200 rounded-2xl text-slate-400 text-xs italic">
                    Tidak ada foto pendukung diunggah.
                  </div>
                )}
              </div>

              {/* Tanggal Dibuat & Terakhir Diperbarui */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-slate-100">
                <div>
                  <p className="text-xs text-slate-400 font-medium mb-1">
                    Tanggal Dibuat
                  </p>
                  <p className="font-bold text-slate-800">
                    {formatTanggalLong(selectedDetail.tanggal_buat)}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-slate-400 font-medium mb-1">
                    Terakhir Diperbarui
                  </p>
                  <p className="font-bold text-slate-800">
                    {selectedDetail.tanggal_rubah
                      ? formatTanggalLong(selectedDetail.tanggal_rubah)
                      : "-"}
                  </p>
                </div>
              </div>

              {/* Progres Penanganan */}
              <div className="pt-2 border-t border-slate-100 space-y-3">
                <div className="flex items-center gap-2">
                  <Clock className="w-4 h-4 text-red-700" />
                  <p className="font-bold text-slate-800 text-xs sm:text-sm">
                    Progres Penanganan
                  </p>
                </div>

                {selectedStatus === "Ditolak" ? (
                  <div className="rounded-2xl border border-red-200 bg-red-50 p-3.5 text-red-700">
                    <div className="flex items-center gap-2 font-bold text-xs sm:text-sm">
                      <XCircle className="w-4 h-4 shrink-0" />
                      <span>Laporan Ditolak</span>
                    </div>
                    <p className="mt-1 text-xs text-red-600">
                      Laporan tidak dilanjutkan ke tahap penanganan.
                    </p>
                  </div>
                ) : (
                  <div className="grid grid-cols-3 gap-2.5">
                    {stepsProgres.map((st, idx) => {
                      const currentIdx = stepsProgres.findIndex((s) => s.key === selectedStatus);
                      const isCurrent = selectedStatus === st.key;
                      const isCompleted = currentIdx > idx;
                      return (
                        <div
                          key={st.key}
                          className={`p-3 rounded-2xl border text-left transition-all ${
                            isCurrent || isCompleted
                              ? "bg-red-50/60 border-red-200 text-red-900 shadow-2xs"
                              : "bg-slate-50/70 border-slate-200/80 text-slate-500"
                          }`}
                        >
                          <div className="flex items-center gap-1.5 mb-1">
                            <span
                              className={`w-5 h-5 rounded-full text-[10px] font-bold flex items-center justify-center shrink-0 ${
                                isCompleted
                                  ? "bg-emerald-600 text-white"
                                  : isCurrent
                                    ? "bg-red-700 text-white"
                                    : "bg-slate-200 text-slate-600"
                              }`}
                            >
                              {isCompleted ? (
                                <CheckCircle2 className="w-3.5 h-3.5" />
                              ) : (
                                st.num
                              )}
                            </span>
                            {isCurrent && (
                              <span className="text-[9px] font-extrabold uppercase text-red-600 tracking-wider">
                                SAAT INI
                              </span>
                            )}
                          </div>
                          <p
                            className={`text-xs font-bold ${
                              isCurrent || isCompleted ? "text-red-900" : "text-slate-600"
                            }`}
                          >
                            {st.label}
                          </p>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Riwayat Perubahan Status */}
              <div className="pt-2 border-t border-slate-100 space-y-3">
                <div className="flex items-center gap-2">
                  <Clock className="w-4 h-4 text-red-700" />
                  <p className="font-bold text-slate-800 text-xs sm:text-sm">
                    Riwayat Perubahan Status
                  </p>
                </div>

                <div className="space-y-2">
                  {selectedDetail.riwayat_status &&
                  selectedDetail.riwayat_status.length > 0 ? (
                    [...selectedDetail.riwayat_status]
                      .sort((a, b) => {
                        const tanggalA = new Date(
                          a.tanggal_merubah || 0
                        ).getTime();
                        const tanggalB = new Date(
                          b.tanggal_merubah || 0
                        ).getTime();
                        return tanggalA - tanggalB;
                      })
                      .map((rs, idx) => (
                        <div
                          key={rs.id_status ?? `${rs.tanggal_merubah}-${idx}`}
                          className="flex items-center justify-between bg-slate-50 p-2.5 rounded-xl border border-slate-100"
                        >
                          <div className="flex items-center gap-2">
                            {renderStatusBadge(rs.status_laporan)}
                          </div>
                          <span className="text-xs text-slate-400 font-medium">
                            {formatTanggalTime(rs.tanggal_merubah)}
                          </span>
                        </div>
                      ))
                  ) : (
                    <div className="flex items-center justify-between bg-slate-50 p-2.5 rounded-xl border border-slate-100">
                      <div className="flex items-center gap-2">
                        {renderStatusBadge(selectedDetail.status_terkini)}
                      </div>
                      <span className="text-xs text-slate-400 font-medium">
                        {formatTanggalTime(selectedDetail.tanggal_buat)}
                      </span>
                    </div>
                  )}
                </div>
              </div>

              {/* Tanggapan Admin */}
              <div className="pt-2 border-t border-slate-100 space-y-2">
                <p className="font-bold text-slate-800 text-xs sm:text-sm">
                  Tanggapan Admin
                </p>
                <div className="bg-slate-50 p-3.5 rounded-2xl border border-slate-200/60 text-slate-600 text-xs leading-relaxed">
                  {selectedDetail.pesan_tanggapan ||
                    "Belum ada tanggapan dari admin untuk laporan ini."}
                </div>
              </div>
            </div>

            {/* Footer Modal */}
            <div className="px-4 py-3.5 sm:px-6 sm:py-4 border-t border-slate-100 bg-slate-50/50 flex flex-col sm:flex-row items-center justify-between gap-2.5 sm:gap-3 shrink-0">
              {selectedStatus === "Terkirim" ? (
                <div className="flex items-center gap-2 text-xs text-amber-700 bg-amber-50 px-3 py-2 sm:py-1.5 rounded-xl border border-amber-200/60 w-full sm:w-auto">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>
                    Pengajuan ini masih dapat diubah sebelum diproses.
                  </span>
                </div>
              ) : (
                <span className="text-xs text-slate-400 self-start sm:self-center">
                  {selectedStatus === "Selesai"
                    ? "Laporan telah selesai ditangani."
                    : selectedStatus === "Ditolak"
                      ? "Laporan ditolak oleh admin."
                      : "Laporan dalam penanganan."}
                </span>
              )}

              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 w-full sm:w-auto justify-end">
                {selectedStatus === "Terkirim" && (
                  <button
                    type="button"
                    onClick={() =>
                      handleGoToUbahPengajuan(selectedDetail.id_laporan)
                    }
                    className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl border border-[#7A0C0C]/25 bg-red-50 px-4 py-2 text-sm font-semibold text-[#7A0C0C] transition hover:bg-red-100 cursor-pointer"
                  >
                    <Edit3 className="h-4 w-4" />
                    <span>Ubah Pengajuan</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setSelectedDetail(null)}
                  className="w-full sm:w-auto min-h-[42px] rounded-xl bg-[#7A0C0C] px-5 py-2 text-sm font-semibold text-white transition hover:bg-[#650909] cursor-pointer"
                >
                  Tutup
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Lightbox Pratinjau Foto Ukuran Tetap */}
      <ImagePreviewModal
        images={previewGallery?.images ?? []}
        activeIndex={previewGallery ? previewGallery.index : null}
        onClose={() => setPreviewGallery(null)}
        onChangeIndex={(index) =>
          setPreviewGallery((prev) => (prev ? { ...prev, index } : null))
        }
        titlePrefix="Foto Bukti"
      />
    </div>
  );
}
