"use client";

import React, { useState, useEffect, useCallback, useMemo, useRef } from "react";
import Sidebar from "@/components/Sidebar";
import Navbar from "@/components/Navbar";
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
import { useRouter } from "next/navigation";
import {
  Search,
  FileText,
  Clock,
  CheckCircle2,
  XCircle,
  ChevronRight,
  RefreshCw,
  Loader2,
  Paperclip,
  X,
  MapPin,
  Edit3,
  AlertCircle,
  ZoomIn,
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
    case "Sedang Diverifikasi":
      return {
        badge: "bg-amber-50 text-amber-700 border-amber-200",
        dot: "bg-amber-500",
      };
    case "Terverifikasi":
      return {
        badge: "bg-indigo-50 text-indigo-700 border-indigo-200",
        dot: "bg-indigo-500",
      };
    case "Diproses":
      return {
        badge: "bg-purple-50 text-[#7A0C0C] border-purple-200",
        dot: "bg-[#7A0C0C]",
      };
    case "Selesai":
      return {
        badge: "bg-emerald-50 text-emerald-700 border-emerald-200",
        dot: "bg-emerald-500",
      };
    case "Ditolak":
      return {
        badge: "bg-red-50 text-red-700 border-red-200",
        dot: "bg-red-500",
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
  const [loadingRowFotoId, setLoadingRowFotoId] = useState<number | null>(null);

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

  const handleOpenRowFoto = useCallback(
    async (lap: LaporanItem) => {
      const existingFotos = getFotoList(
        lap.foto as string | string[] | null | undefined
      )
        .map(resolveFotoUrl)
        .filter((url) => url.length > 0);

      if (existingFotos.length === 1) {
        setPreviewGallery({ images: existingFotos, index: 0 });
        return;
      }
      if (existingFotos.length > 1) {
        setSelectedDetail(lap);
        return;
      }
      if (!lap.has_foto) {
        return;
      }

      setLoadingRowFotoId(lap.id_laporan);
      try {
        const loadedFoto = await ensureDetailFotoLoaded(lap);
        const resolvedFotos = getFotoList(
          loadedFoto as string | string[] | null | undefined
        )
          .map(resolveFotoUrl)
          .filter((url) => url.length > 0);

        if (resolvedFotos.length === 1) {
          setPreviewGallery({ images: resolvedFotos, index: 0 });
        } else {
          setSelectedDetail({ ...lap, foto: loadedFoto });
        }
      } finally {
        setLoadingRowFotoId((current) =>
          current === lap.id_laporan ? null : current
        );
      }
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
      <div className="flex h-screen w-full items-center justify-center bg-[#F3F4F6]">
        <div className="flex flex-col items-center gap-3">
          <Loader2 className="w-8 h-8 animate-spin text-[#7A0C0C]" />
          <p className="text-slate-600 text-sm font-medium">
            Memeriksa autentikasi...
          </p>
        </div>
      </div>
    );
  }

  const stepsProgres: { key: StatusLaporanTerkini; label: string; num: number }[] = [
    { key: "Terkirim", label: "Terkirim", num: 1 },
    { key: "Sedang Diverifikasi", label: "Sedang Diverifikasi", num: 2 },
    { key: "Terverifikasi", label: "Terverifikasi", num: 3 },
    { key: "Diproses", label: "Diproses", num: 4 },
    { key: "Selesai", label: "Selesai", num: 5 },
  ];

  const selectedStatus = selectedDetail
    ? normalizeLaporanStatus(selectedDetail.status_terkini)
    : "Terkirim";

  return (
    <div className="flex h-[100dvh] md:h-screen w-full overflow-hidden bg-[#F3F4F6] font-sans text-slate-800">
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

      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <Navbar
          pageTitle="Riwayat Laporan"
          userName={nama}
          userRole={role}
          onToggleSidebar={() => setIsSidebarOpen(true)}
        />

        <main className="flex-1 overflow-y-auto overflow-x-hidden bg-[#F3F4F6] px-3 py-3 pb-[max(1rem,env(safe-area-inset-bottom))] sm:px-5 sm:py-4 md:p-6 lg:p-8">
          <div className="mx-auto max-w-6xl space-y-3 md:space-y-5">
            {fetchError && (
              <NetworkErrorAlert
                message={fetchError}
                onRetry={() => void fetchLaporan()}
                retrying={loading}
                onDismiss={() => setFetchError("")}
              />
            )}
            {/* ═══ KELOMPOK 1: RINGKASAN ARSIP RIWAYAT LAPORAN ═══ */}
            <section aria-label="Ringkasan Riwayat Laporan">
              {/* Mobile: 3 Card Status Arsip Kompak */}
              <div className="md:hidden">
                <div className="grid grid-cols-3 gap-2 text-center">
                  <div className="bg-white rounded-xl border border-slate-200/80 shadow-2xs px-1.5 py-2.5 flex flex-col items-center">
                    <div className="w-7 h-7 rounded-lg bg-red-50 text-[#7A0C0C] flex items-center justify-center border border-red-100 mb-1">
                      <FileText className="w-3.5 h-3.5" />
                    </div>
                    <span className="text-base font-extrabold text-slate-900 leading-none">
                      {totalRiwayat}
                    </span>
                    <span className="text-[10px] font-semibold text-slate-500 mt-1 truncate max-w-full">
                      Total Riwayat
                    </span>
                  </div>

                  <div className="bg-white rounded-xl border border-emerald-200/70 shadow-2xs px-1.5 py-2.5 flex flex-col items-center">
                    <div className="w-7 h-7 rounded-lg bg-emerald-50 text-emerald-600 flex items-center justify-center border border-emerald-100 mb-1">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                    </div>
                    <span className="text-base font-extrabold text-emerald-600 leading-none">
                      {selesaiCount}
                    </span>
                    <span className="text-[10px] font-semibold text-slate-500 mt-1 truncate max-w-full">
                      Selesai
                    </span>
                  </div>

                  <div className="bg-white rounded-xl border border-red-200/70 shadow-2xs px-1.5 py-2.5 flex flex-col items-center">
                    <div className="w-7 h-7 rounded-lg bg-red-50 text-red-600 flex items-center justify-center border border-red-100 mb-1">
                      <XCircle className="w-3.5 h-3.5" />
                    </div>
                    <span className="text-base font-extrabold text-red-700 leading-none">
                      {ditolakCount}
                    </span>
                    <span className="text-[10px] font-semibold text-slate-500 mt-1 truncate max-w-full">
                      Ditolak
                    </span>
                  </div>
                </div>
              </div>

              {/* Desktop: 3 KPI Cards Arsip (Selesai & Ditolak) */}
              <div className="hidden md:grid md:grid-cols-3 gap-4">
                <div className="bg-white p-4.5 rounded-2xl border border-slate-200/80 shadow-2xs flex items-center justify-between">
                  <div>
                    <p className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">
                      TOTAL RIWAYAT
                    </p>
                    <h3 className="text-2xl font-extrabold text-slate-900 mt-1">
                      {totalRiwayat}
                    </h3>
                    <p className="text-[11px] text-slate-400 mt-1">
                      Selesai &amp; ditolak
                    </p>
                  </div>
                  <div className="w-10 h-10 rounded-xl bg-red-50 text-[#7A0C0C] flex items-center justify-center border border-red-100 shrink-0">
                    <FileText className="w-5 h-5" />
                  </div>
                </div>

                <div className="bg-white p-4.5 rounded-2xl border border-slate-200/80 shadow-2xs flex items-center justify-between">
                  <div>
                    <p className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">
                      SELESAI
                    </p>
                    <h3 className="text-2xl font-extrabold text-emerald-600 mt-1">
                      {selesaiCount}
                    </h3>
                    <p className="text-[11px] text-emerald-600/80 mt-1">
                      Masalah tuntas
                    </p>
                  </div>
                  <div className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center border border-emerald-100 shrink-0">
                    <CheckCircle2 className="w-5 h-5" />
                  </div>
                </div>

                <div className="bg-white p-4.5 rounded-2xl border border-slate-200/80 shadow-2xs flex items-center justify-between">
                  <div>
                    <p className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">
                      DITOLAK
                    </p>
                    <h3 className="text-2xl font-extrabold text-red-700 mt-1">
                      {ditolakCount}
                    </h3>
                    <p className="text-[11px] text-slate-400 mt-1">
                      Duplikasi / Tidak valid
                    </p>
                  </div>
                  <div className="w-10 h-10 rounded-xl bg-red-50 text-red-600 flex items-center justify-center border border-red-100 shrink-0">
                    <XCircle className="w-5 h-5" />
                  </div>
                </div>
              </div>
            </section>

            {/* ═══ KELOMPOK 2: PENCARIAN, FILTER & DAFTAR LAPORAN ═══ */}
            <section
              aria-label="Filter dan Daftar Laporan"
              className="min-w-0 bg-white rounded-2xl border border-slate-200/90 shadow-xs md:border-slate-200/80 md:shadow-2xs overflow-hidden w-full"
            >
              {/* Mobile: Header, Pencarian & Filter terintegrasi di dalam card Daftar Laporan (selaras dengan lihat-status) */}
              <div className="md:hidden p-3 sm:p-4 border-b border-slate-100 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <h3 className="text-sm font-bold text-slate-800">
                      Daftar Riwayat Laporan
                    </h3>
                    <p className="mt-0.5 text-[11px] text-slate-500">
                      {filteredList.length} laporan ditemukan
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {(searchTerm || filterStatus !== "Semua" || filterKategori !== "Semua") && (
                      <button
                        type="button"
                        onClick={() => {
                          setSearchTerm("");
                          setFilterStatus("Semua");
                          setFilterKategori("Semua");
                          setCurrentPage(1);
                        }}
                        className="text-xs font-semibold text-[#7A0C0C] hover:underline cursor-pointer"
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
                      className="w-8 h-8 shrink-0 inline-flex items-center justify-center bg-slate-100 hover:bg-slate-200 active:bg-slate-200 rounded-lg text-slate-600 transition-colors cursor-pointer"
                    >
                      <RefreshCw
                        className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`}
                      />
                    </button>
                  </div>
                </div>

                <div className="space-y-2">
                  <div className="relative">
                    <Search className="pointer-events-none w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={searchTerm}
                      onChange={(e) => setSearchTerm(e.target.value)}
                      placeholder="Cari ID, lokasi, atau deskripsi..."
                      className="h-10 w-full rounded-xl border border-slate-200 bg-slate-50/70 pl-9 pr-3 text-sm outline-none transition focus:border-[#7A0C0C] focus:bg-white focus:ring-2 focus:ring-[#7A0C0C]/10"
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <select
                      aria-label="Filter status"
                      value={filterStatus}
                      onChange={(e) => setFilterStatus(e.target.value)}
                      className="h-9.5 w-full min-w-0 rounded-xl border border-slate-200 bg-slate-50/70 px-2.5 text-xs font-medium text-slate-700 outline-none transition focus:border-[#7A0C0C] focus:bg-white cursor-pointer"
                    >
                      <option value="Semua">Semua Status</option>
                      {STATUS_OPTIONS.map((st) => (
                        <option key={st} value={st}>
                          {st}
                        </option>
                      ))}
                    </select>

                    <select
                      aria-label="Filter kategori"
                      value={filterKategori}
                      onChange={(e) => setFilterKategori(e.target.value)}
                      className="h-9.5 w-full min-w-0 rounded-xl border border-slate-200 bg-slate-50/70 px-2.5 text-xs font-medium text-slate-700 outline-none transition focus:border-[#7A0C0C] focus:bg-white cursor-pointer"
                    >
                      <option value="Semua">Semua Kategori</option>
                      <option value="Fasilitas">Fasilitas</option>
                      <option value="Kebersihan">Kebersihan</option>
                    </select>
                  </div>
                </div>
              </div>

              {/* Panel Pencarian & Filter — Desktop tergabung di bagian atas Kelompok 2 */}
              <div className="hidden md:flex p-4 border-b border-slate-200/80 flex-row items-center justify-between gap-3">
                <div className="relative flex-1">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    placeholder="Cari id laporan, deskripsi laporan, atau lokasi..."
                    className="w-full pl-10 pr-4 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs sm:text-sm outline-none focus:border-[#7A0C0C] transition-colors"
                  />
                </div>

                <div className="flex items-center gap-2 flex-wrap">
                  {/* Filter Status */}
                  <select
                    value={filterStatus}
                    onChange={(e) => setFilterStatus(e.target.value)}
                    className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-700 outline-none cursor-pointer"
                  >
                    <option value="Semua">Status: Semua</option>
                    {STATUS_OPTIONS.map((st) => (
                      <option key={st} value={st}>
                        {st}
                      </option>
                    ))}
                  </select>

                  {/* Filter Kategori */}
                  <select
                    value={filterKategori}
                    onChange={(e) => setFilterKategori(e.target.value)}
                    className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-700 outline-none cursor-pointer"
                  >
                    <option value="Semua">Kategori: Semua</option>
                    <option value="Fasilitas">Fasilitas</option>
                    <option value="Kebersihan">Kebersihan</option>
                  </select>

                  <button
                    onClick={() => void fetchLaporan(false)}
                    disabled={loading}
                    aria-label="Muat ulang data"
                    className="w-8 h-8 inline-flex items-center justify-center bg-slate-100 hover:bg-slate-200 rounded-lg text-slate-600 transition-colors cursor-pointer shrink-0"
                    title="Muat ulang data"
                  >
                    <RefreshCw
                      className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`}
                    />
                  </button>
                </div>
              </div>

              {/* Tabel Mobile — fit 1 layar tanpa scroll horizontal, klik baris untuk detail */}
              <div className="md:hidden w-full">
                <div className="px-3 py-2.5 bg-slate-50/80 border-b border-slate-200/80">
                  <h3 className="text-[11px] font-bold text-slate-600 uppercase tracking-wider">
                    LAPORAN
                  </h3>
                </div>
                <table className="w-full table-fixed text-left border-collapse">
                  <colgroup>
                    <col />
                    <col className="w-[106px]" />
                  </colgroup>
                  <tbody className="divide-y divide-slate-100">
                    {loading ? (
                      <tr>
                        <td
                          colSpan={2}
                          className="py-10 text-center text-xs text-slate-400"
                        >
                          <Loader2 className="w-6 h-6 animate-spin mx-auto mb-2 text-[#7A0C0C]" />
                          Memuat riwayat laporan...
                        </td>
                      </tr>
                    ) : paginatedData.length === 0 ? (
                      <tr>
                        <td
                          colSpan={2}
                          className="py-10 text-center text-xs text-slate-400"
                        >
                          {archivedLaporanList.length === 0
                            ? "Belum ada riwayat laporan yang selesai atau ditolak."
                            : "Tidak ada riwayat laporan yang sesuai filter."}
                        </td>
                      </tr>
                    ) : (
                      paginatedData.map((lap) => {
                        const statusNorm = normalizeLaporanStatus(lap.status_terkini);
                        const statusStyle = getStatusBadgeStyle(statusNorm);

                        return (
                          <tr
                            key={`mobile-${lap.id_laporan}`}
                            role="button"
                            tabIndex={0}
                            onClick={() => handleOpenDetail(lap)}
                            onKeyDown={(e) => {
                              if (e.key === "Enter" || e.key === " ") {
                                e.preventDefault();
                                handleOpenDetail(lap);
                              }
                            }}
                            className="active:bg-red-50/60 hover:bg-slate-50/90 transition-colors cursor-pointer"
                          >
                            <td className="px-3 py-3 align-middle min-w-0">
                              <p className="font-bold text-slate-900 text-xs flex items-center gap-1 min-w-0">
                                <MapPin className="w-3.5 h-3.5 shrink-0 text-[#7A0C0C]" />
                                <span className="truncate">{lap.lokasi || "-"}</span>
                              </p>
                              <p className="text-[11px] text-slate-500 mt-0.5 line-clamp-1">
                                {lap.deskripsi}
                              </p>
                              <div className="mt-1.5 flex items-center gap-1.5 flex-wrap text-[10px] text-slate-400">
                                <span className="font-medium text-slate-500">
                                  {lap.tanggal_kejadian || "-"}
                                </span>
                                <span>•</span>
                                <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 font-semibold border border-slate-200/70">
                                  {lap.kategori_laporan}
                                </span>
                              </div>
                            </td>
                            <td className="px-3 py-3 align-middle text-right">
                              <span
                                className={`inline-flex max-w-full items-center gap-1 px-2 py-1 rounded-full text-[10px] font-semibold border ${statusStyle.badge}`}
                              >
                                <span
                                  className={`w-1.5 h-1.5 rounded-full shrink-0 ${statusStyle.dot}`}
                                />
                                <span className="truncate">
                                  {statusNorm === "Sedang Diverifikasi"
                                    ? "Diverifikasi"
                                    : statusNorm}
                                </span>
                              </span>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>

              {/* Tabel Desktop (dipertahankan) */}
              <div className="hidden md:block overflow-x-auto w-full">
                <table className="w-full text-left text-xs sm:text-sm border-collapse">
                  <thead className="bg-slate-50/90 border-b border-slate-200 text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                    <tr>
                      <th className="px-4 py-3.5 whitespace-nowrap">
                        Tanggal & Waktu
                      </th>
                      <th className="px-4 py-3.5">Lokasi & Deskripsi Kejadian</th>
                      <th className="px-4 py-3.5 whitespace-nowrap text-center">
                        Kategori
                      </th>
                      <th className="px-4 py-3.5 whitespace-nowrap text-center">
                        Status
                      </th>
                      <th className="px-4 py-3.5 whitespace-nowrap text-center">
                        Lampiran
                      </th>
                      <th className="px-4 py-3.5 text-right whitespace-nowrap">
                        Aksi
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {loading ? (
                      <tr>
                        <td
                          colSpan={6}
                          className="py-12 text-center text-slate-400"
                        >
                          <Loader2 className="w-6 h-6 animate-spin mx-auto mb-2 text-[#7A0C0C]" />
                          Memuat riwayat laporan...
                        </td>
                      </tr>
                    ) : paginatedData.length === 0 ? (
                      <tr>
                        <td
                          colSpan={6}
                          className="py-12 text-center text-slate-400"
                        >
                          {archivedLaporanList.length === 0
                            ? "Belum ada riwayat laporan yang selesai atau ditolak."
                            : "Tidak ada riwayat laporan yang sesuai pencarian atau filter."}
                        </td>
                      </tr>
                    ) : (
                      paginatedData.map((lap) => {
                        const rawFoto = lap.foto as
                          | string
                          | string[]
                          | null
                          | undefined;
                        const rowFotos = getFotoList(rawFoto)
                          .map(resolveFotoUrl)
                          .filter((url) => url.length > 0);
                        const firstFotoUrl = rowFotos[0] || "";

                        return (
                          <tr
                            key={lap.id_laporan}
                            className="hover:bg-slate-50/80 transition-colors"
                          >
                            <td className="px-4 py-3.5 align-middle whitespace-nowrap text-xs text-slate-500">
                              <span className="font-semibold text-slate-800 block">
                                {lap.tanggal_kejadian || "-"}
                              </span>
                            </td>
                            <td className="px-4 py-3.5 align-middle">
                              <p className="font-bold text-slate-900 text-xs sm:text-sm flex items-center gap-1.5 min-w-0">
                                <MapPin className="w-3.5 h-3.5 shrink-0 text-[#7A0C0C]" />
                                <span className="truncate">{lap.lokasi || "-"}</span>
                              </p>
                              <p className="text-[11px] text-slate-500 mt-0.5 line-clamp-1">
                                {lap.deskripsi}
                              </p>
                            </td>
                            <td className="px-4 py-3.5 align-middle text-center whitespace-nowrap">
                              <span className="inline-block px-2.5 py-1 rounded-md text-[11px] font-semibold bg-slate-100 text-slate-700 border border-slate-200">
                                {lap.kategori_laporan}
                              </span>
                            </td>
                            <td className="px-4 py-3.5 align-middle text-center whitespace-nowrap">
                              {renderStatusBadge(lap.status_terkini)}
                            </td>
                            <td className="px-4 py-3.5 align-middle text-center whitespace-nowrap text-xs text-slate-500">
                              {firstFotoUrl || Boolean(lap.has_foto) ? (
                                <button
                                  type="button"
                                  disabled={loadingRowFotoId === lap.id_laporan}
                                  onClick={() => {
                                    void handleOpenRowFoto(lap);
                                  }}
                                  title="Klik untuk melihat foto"
                                  className="inline-flex items-center gap-1 bg-slate-100 hover:bg-red-50 hover:text-[#7A0C0C] hover:border-red-200 px-2.5 py-1 rounded-md border border-slate-200 text-slate-700 text-[11px] font-medium transition-colors cursor-pointer disabled:opacity-60"
                                >
                                  {loadingRowFotoId === lap.id_laporan ? (
                                    <Loader2 className="w-3 h-3 shrink-0 animate-spin" />
                                  ) : (
                                    <Paperclip className="w-3 h-3 shrink-0" />
                                  )}
                                  <span>
                                    {rowFotos.length > 1
                                      ? `Foto (${rowFotos.length})`
                                      : "Foto"}
                                  </span>
                                </button>
                              ) : hasBlobFoto(rawFoto) ? (
                                <span
                                  className="text-[11px] text-amber-600 italic"
                                  title="File tidak terunggah ke server"
                                >
                                  Gagal unggah
                                </span>
                              ) : (
                                <span className="text-slate-300">-</span>
                              )}
                            </td>
                            <td className="px-4 py-3.5 align-middle text-right whitespace-nowrap">
                              <button
                                onClick={() => handleOpenDetail(lap)}
                                className="px-3.5 py-1.5 rounded-lg bg-[#7A0C0C] hover:bg-[#9E1B1B] text-white text-xs font-semibold shadow-2xs transition-all inline-flex items-center gap-1 cursor-pointer"
                              >
                                <span>Detail</span>
                                <ChevronRight className="w-3.5 h-3.5" />
                              </button>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>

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
            <div className="p-4 sm:p-6 overflow-y-auto space-y-5 sm:space-y-6 text-xs sm:text-sm">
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

                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-2.5">
                  {stepsProgres.map((st) => {
                    const isCurrent = selectedStatus === st.key;
                    return (
                      <div
                        key={st.key}
                        className={`p-3 rounded-2xl border text-left transition-all ${
                          isCurrent
                            ? "bg-red-50/60 border-red-200 text-red-900 shadow-2xs"
                            : "bg-slate-50/70 border-slate-200/80 text-slate-500"
                        }`}
                      >
                        <div className="flex items-center gap-1.5 mb-1">
                          <span
                            className={`w-5 h-5 rounded-full text-[10px] font-bold flex items-center justify-center shrink-0 ${
                              isCurrent
                                ? "bg-red-700 text-white"
                                : "bg-slate-200 text-slate-600"
                            }`}
                          >
                            {st.num}
                          </span>
                          {isCurrent && (
                            <span className="text-[9px] font-extrabold uppercase text-red-600 tracking-wider">
                              SAAT INI
                            </span>
                          )}
                        </div>
                        <p
                          className={`text-xs font-bold ${
                            isCurrent ? "text-red-900" : "text-slate-600"
                          }`}
                        >
                          {st.label}
                        </p>
                      </div>
                    );
                  })}
                </div>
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
                    Pengajuan ini masih dapat diubah sebelum diverifikasi.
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
