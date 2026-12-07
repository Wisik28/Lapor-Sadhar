"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion } from "framer-motion";
import Sidebar from "@/components/Sidebar";
import ImagePreviewModal from "@/components/ImagePreviewModal";
import { NetworkErrorAlert } from "@/components/NetworkErrorAlert";
import { laporanApi, authApi, type LaporanItem, type StatusLaporan } from "@/lib/api";
import { formatUserFriendlyError, isOffline } from "@/lib/networkError";
import { useAuthProtection } from "@/lib/useAuth";
import { getFotoList, getFotoUrl, getThumbnailFotoUrl } from "@/lib/laporanPhoto";
import { isActiveLaporanStatus } from "@/lib/laporanStatus";
import { subscribeAdminNotificationSync } from "@/lib/notificationEvents";
import { useDebounce } from "@/hooks/useDebounce";
import { useBodyScrollLock } from "@/hooks/useBodyScrollLock";
import {
  AlertCircle,
  CalendarDays,
  CheckCircle2,
  Clock3,
  Edit3,
  Eye,
  FileText,
  Filter,
  Loader2,
  MapPin,
  Menu,
  RefreshCw,
  Search,
  User,
  X,
  XCircle,
} from "lucide-react";

// Halaman Lihat Status dibuat dalam satu file page.tsx.
// Data diambil dari API Laravel melalui laporanApi.getAll().

type StatusKey = "Terkirim" | "Diproses" | "Ditolak" | "Selesai";
type LaporanDenganTanggapan = LaporanItem & {
  nama_pelapor?: string;
  pesan_tanggapan?: string | null;
};

const STATUS_CONFIG: Record<
  StatusKey,
  { label: string; text: string; bg: string; border: string; dot: string }
> = {
  Terkirim: {
    label: "Terkirim",
    text: "text-blue-700",
    bg: "bg-blue-50",
    border: "border-blue-200",
    dot: "bg-blue-500",
  },
  Diproses: {
    label: "Diproses",
    text: "text-amber-700",
    bg: "bg-amber-50",
    border: "border-amber-200",
    dot: "bg-amber-500",
  },
  Ditolak: {
    label: "Ditolak",
    text: "text-red-700",
    bg: "bg-red-50",
    border: "border-red-200",
    dot: "bg-red-500",
  },
  Selesai: {
    label: "Selesai",
    text: "text-emerald-700",
    bg: "bg-emerald-50",
    border: "border-emerald-200",
    dot: "bg-emerald-500",
  },
};

const STATUS_FILTERS = ["Semua", "Terkirim", "Diproses"] as const;

const KATEGORI_FILTERS = ["Semua", "Fasilitas", "Kebersihan"] as const;

function normalisasiStatus(value?: string | null): StatusKey {
  const status = (value ?? "Terkirim")
    .trim()
    .toLowerCase()
    .replace(/[_-]/g, " ")
    .replace(/\s+/g, " ");

  if (status.includes("tolak")) {
    return "Ditolak";
  }

  if (status.includes("selesai")) {
    return "Selesai";
  }

  if (
    status.includes("proses") ||
    status.includes("kerja") ||
    status.includes("verifikasi")
  ) {
    return "Diproses";
  }

  return "Terkirim";
}

function formatTanggal(value?: string | null): string {
  if (!value) return "-";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString("id-ID", {
    day: "2-digit",
    month: "long",
    year: "numeric",
  });
}

function formatTanggalWaktu(value?: string | null): string {
  if (!value) return "Waktu belum tersedia";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString("id-ID", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function StatusBadge({ status }: { status: string }) {
  const config = STATUS_CONFIG[normalisasiStatus(status)];
  return (
    <span className={`inline-flex items-center gap-1 md:gap-1.5 rounded-full border px-2.5 py-0.5 md:px-3 md:py-1 text-[11px] md:text-xs font-semibold ${config.bg} ${config.border} ${config.text}`}>
      <span className={`h-1.5 w-1.5 rounded-full ${config.dot}`} />
      {config.label}
    </span>
  );
}

function ProgressStatus({ status }: { status: StatusKey }) {
  const steps: StatusKey[] = ["Terkirim", "Diproses", "Selesai"];

  // Tampilan khusus jika laporan ditolak
  if (status === "Ditolak") {
    return (
      <div className="rounded-xl border border-red-200 bg-red-50 p-4">
        <div className="flex items-center gap-2 text-red-700">
          <XCircle className="h-5 w-5" />
          <p className="font-bold">Laporan Ditolak</p>
        </div>

        <p className="mt-1 text-sm text-red-600">
          Laporan tidak dilanjutkan ke tahap penanganan.
        </p>
      </div>
    );
  }

  const currentIndex = steps.indexOf(status);

  return (
    <div className="grid grid-cols-3 gap-2.5 sm:gap-3">
      {steps.map((step, index) => {
        const completed = index < currentIndex;
        const current = index === currentIndex;

        return (
          <div
            key={step}
            className={`rounded-xl border p-3 ${
              completed || current
                ? "border-[#7A0C0C]/20 bg-red-50"
                : "border-slate-200 bg-slate-50"
            }`}
          >
            <div className="mb-2 flex items-center gap-2">
              <span
                className={`flex h-6 w-6 items-center justify-center rounded-full text-xs font-bold ${
                  completed
                    ? "bg-emerald-600 text-white"
                    : current
                      ? "bg-[#7A0C0C] text-white"
                      : "bg-slate-200 text-slate-500"
                }`}
              >
                {completed ? (
                  <CheckCircle2 className="h-4 w-4" />
                ) : (
                  index + 1
                )}
              </span>

              {current && (
                <span className="text-[10px] font-bold uppercase tracking-wide text-[#7A0C0C]">
                  Saat ini
                </span>
              )}
            </div>

            <p
              className={`text-xs font-bold ${
                completed || current
                  ? "text-[#7A0C0C]"
                  : "text-slate-400"
              }`}
            >
              {STATUS_CONFIG[step].label}
            </p>
          </div>
        );
      })}
    </div>
  );
}

export default function LihatStatusPage() {
  const router = useRouter();
  const { isLoading: authLoading, user } = useAuthProtection();

  const [laporan, setLaporan] = useState<LaporanDenganTanggapan[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [keyword, setKeyword] = useState("");
  const debouncedKeyword = useDebounce(keyword, 500);
  const [filterStatus, setFilterStatus] = useState<(typeof STATUS_FILTERS)[number]>("Semua");
  const [filterKategori, setFilterKategori] = useState<(typeof KATEGORI_FILTERS)[number]>("Semua");
  const [laporanTerpilih, setLaporanTerpilih] = useState<number | null>(null);
  const [isDetailOpen, setIsDetailOpen] = useState(false);
  const [activePhotoIndex, setActivePhotoIndex] = useState<number | null>(null);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);
  const itemsPerPage = 10;

  useBodyScrollLock(isDetailOpen);

  useEffect(() => {
    if (!isDetailOpen || activePhotoIndex !== null) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setIsDetailOpen(false);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isDetailOpen, activePhotoIndex]);

  useEffect(() => {
    const timer = window.setTimeout(() => setCurrentPage(1), 0);
    return () => window.clearTimeout(timer);
  }, [debouncedKeyword, filterStatus, filterKategori]);

  const identifier = user?.nim || user?.nomor_identitas || "";

  const lastEtagRef = useRef<string | null>(null);
  const laporanTerpilihRef = useRef<number | null>(null);
  const photoCacheRef = useRef<
    Record<number, { foto: string | string[] | null; updatedKey: string }>
  >({});
  const [loadingFotoId, setLoadingFotoId] = useState<number | null>(null);

  useEffect(() => {
    laporanTerpilihRef.current = laporanTerpilih;
  }, [laporanTerpilih]);

  const muatLaporan = useCallback(async (showRefresh = false, silent = false, bypassEtag = false) => {
    if (!identifier) {
      setLoading(false);
      setError("Nomor identitas akun tidak ditemukan. Silakan login kembali.");
      return;
    }

    // Hindari background polling ketika perangkat sedang offline
    if (silent && isOffline()) {
      return;
    }

    if (showRefresh) setRefreshing(true);
    else if (!silent) setLoading(true);
    if (!silent) setError("");

    try {
      const response = await laporanApi.getAll(identifier, {
        include_foto: false,
        ifNoneMatch: silent && !bypassEtag ? lastEtagRef.current : undefined,
      });

      if (response.not_modified) {
        if (response.etag) {
          lastEtagRef.current = response.etag;
        }
        return;
      }

      if (response.status !== "success" || !Array.isArray(response.data)) {
        throw new Error(response.message || "Data laporan gagal dimuat.");
      }

      lastEtagRef.current = response.etag ?? null;
      setError("");
      const data = (response.data as LaporanDenganTanggapan[]).map((item) => {
        const updatedKey = String(item.tanggal_rubah ?? item.tanggal_buat ?? "");
        const cached = photoCacheRef.current[item.id_laporan];
        if (cached && cached.updatedKey === updatedKey && item.foto == null) {
          return { ...item, foto: cached.foto };
        }
        if (cached && cached.updatedKey !== updatedKey) {
          delete photoCacheRef.current[item.id_laporan];
        }
        return item;
      });
      setLaporan(data);
      const activeData = data.filter((item) =>
        isActiveLaporanStatus(item.status_terkini)
      );
      const currentSelectedId = laporanTerpilihRef.current;
      const stillActive =
        currentSelectedId !== null &&
        activeData.some((item) => item.id_laporan === currentSelectedId);
      if (!stillActive) {
        if (currentSelectedId !== null) {
          setIsDetailOpen(false);
        }
        setLaporanTerpilih(
          activeData.length > 0 ? activeData[0].id_laporan : null
        );
      }
    } catch (err) {
      setError(
        formatUserFriendlyError(
          err,
          "load",
          "Gagal memuat data laporan. Silakan coba lagi."
        )
      );
    } finally {
      if (!silent) setLoading(false);
      if (showRefresh) setRefreshing(false);
    }
  }, [identifier]);

  useEffect(() => {
    if (authLoading || !user) return;

    const timeoutId = window.setTimeout(() => {
      void muatLaporan();
    }, 0);

    return () => window.clearTimeout(timeoutId);
  }, [authLoading, user, muatLaporan]);

  useEffect(() => {
    if (authLoading || !user || !identifier) return;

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
        void muatLaporan(false, true);
      }, 15000);
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        void muatLaporan(false, true);
        startPolling();
      } else {
        stopPolling();
      }
    };

    const handleFocus = () => {
      if (document.visibilityState === "visible") {
        void muatLaporan(false, true);
        startPolling();
      }
    };

    const unsubscribeSync = subscribeAdminNotificationSync((reason) => {
      if (reason === "read_updated") return;
      if (document.visibilityState === "visible") {
        void muatLaporan(false, true, true);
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
  }, [authLoading, user, identifier, muatLaporan]);

  // Pemisahan dinamis: Lihat Status Laporan hanya menampilkan laporan aktif (Terkirim, Diproses)
  const laporanAktifList = useMemo(
    () => laporan.filter((item) => isActiveLaporanStatus(item.status_terkini)),
    [laporan]
  );

  const laporanTersaring = useMemo(() => {
    const q = debouncedKeyword.trim().toLowerCase();
    return laporanAktifList.filter((item) => {
      const status = normalisasiStatus(item.status_terkini);
      const cocokStatus = filterStatus === "Semua" || status === filterStatus;
      const cocokKategori = filterKategori === "Semua" || item.kategori_laporan === filterKategori;
      const cocokKeyword = !q || [
        String(item.id_laporan),
        item.lokasi,
        item.deskripsi,
        item.kategori_laporan,
        item.status_terkini,
      ].some((value) => (value || "").toLowerCase().includes(q));
      return cocokStatus && cocokKategori && cocokKeyword;
    });
  }, [laporanAktifList, debouncedKeyword, filterStatus, filterKategori]);

  const totalPages = Math.ceil(laporanTersaring.length / itemsPerPage) || 1;
  const safeCurrentPage = Math.min(currentPage, totalPages);

  const paginatedLaporan = useMemo(() => {
    return laporanTersaring.slice(
      (safeCurrentPage - 1) * itemsPerPage,
      safeCurrentPage * itemsPerPage
    );
  }, [laporanTersaring, safeCurrentPage, itemsPerPage]);

  const laporanAktif =
    laporanAktifList.find((item) => item.id_laporan === laporanTerpilih) ?? null;
  const fotoLaporanAktif = getFotoList(laporanAktif?.foto);

  const ensureDetailFotoLoaded = useCallback(async (item: LaporanDenganTanggapan) => {
    if (item.foto != null || !item.has_foto) {
      return;
    }

    const updatedKey = String(item.tanggal_rubah ?? item.tanggal_buat ?? "");
    const cached = photoCacheRef.current[item.id_laporan];
    if (cached && cached.updatedKey === updatedKey) {
      setLaporan((prev) =>
        prev.map((row) =>
          row.id_laporan === item.id_laporan ? { ...row, foto: cached.foto } : row
        )
      );
      return;
    }

    setLoadingFotoId(item.id_laporan);
    try {
      const detailRes = await laporanApi.getById(item.id_laporan);
      if (detailRes.status === "success" && detailRes.data && !Array.isArray(detailRes.data)) {
        const fetchedFoto = detailRes.data.foto ?? null;
        photoCacheRef.current[item.id_laporan] = {
          foto: fetchedFoto,
          updatedKey,
        };
        setLaporan((prev) =>
          prev.map((row) =>
            row.id_laporan === item.id_laporan ? { ...row, foto: fetchedFoto } : row
          )
        );
      }
    } finally {
      setLoadingFotoId((prev) => (prev === item.id_laporan ? null : prev));
    }
  }, []);
  const statistik = useMemo(() => ({
  total: laporan.length,

  // Hanya menghitung laporan yang sedang diproses
  aktif: laporan.filter(
    (item) => normalisasiStatus(item.status_terkini) === "Diproses"
  ).length,

  selesai: laporan.filter(
    (item) => normalisasiStatus(item.status_terkini) === "Selesai"
  ).length,

  ditolak: laporan.filter(
    (item) => normalisasiStatus(item.status_terkini) === "Ditolak"
  ).length,
}), [laporan]);

  const handleMenuChange = (menu: string) => {
    switch (menu) {
      case "lihat-status":
        router.push("/lihat-status");
        break;
      case "buat-laporan":
        router.push("/buat-laporan");
        break;
      case "riwayat-laporan":
        router.push("/riwayat-laporan");
        break;
      case "ubah-pengajuan":
        router.push("/ubah-pengajuan");
        break;
      default:
        break;
    }
  };

  const handleLogout = async () => {
    await authApi.logout();
    router.replace("/login");
  };

  if (authLoading || (!user && !error)) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F3F4F6]">
        <div className="flex flex-col items-center gap-3 text-slate-600">
          <Loader2 className="h-8 w-8 animate-spin text-[#7A0C0C]" />
          <p className="text-sm font-medium">Memeriksa sesi pengguna...</p>
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-3 bg-[#F3F4F6] px-4 text-center">
        <AlertCircle className="h-10 w-10 text-red-600" />
        <p className="text-sm text-slate-700">Sesi login tidak ditemukan. Silakan masuk kembali.</p>
        <button onClick={() => router.replace("/login")} className="rounded-xl bg-[#7A0C0C] px-5 py-2.5 text-sm font-semibold text-white">Ke halaman login</button>
      </div>
    );
  }

  return (
    <div className="flex h-[100dvh] md:h-screen w-full overflow-hidden bg-[#F3F4F6] font-sans text-slate-800">
      <Sidebar
        activeMenu="lihat-status"
        setActiveMenu={handleMenuChange}
        onLogout={handleLogout}
        isOpenMobile={sidebarOpen}
        onCloseMobile={() => setSidebarOpen(false)}
      />

      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        {/* Sticky Navbar — Solid Deep Maroon (seragam dengan Riwayat Laporan) */}
        <header className="sticky top-0 z-30 shrink-0 h-16 bg-[#6E0D14] text-white">
          <div className="mx-auto flex h-full w-full max-w-6xl items-center justify-between gap-3 px-4 sm:px-6 lg:px-8">
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={() => setSidebarOpen(true)}
                aria-label="Buka menu navigasi"
                className="md:hidden flex items-center justify-center w-10 h-10 -ml-2 rounded-xl text-white hover:bg-white/10 active:bg-white/15 transition-colors shrink-0 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-white/80"
              >
                <Menu className="w-6 h-6 stroke-[2]" />
              </button>
              <h1 className="text-[19px] sm:text-xl font-bold tracking-tight text-white truncate">
                Lihat Status Laporan
              </h1>
            </div>

            <Link
              href="/profile"
              aria-label="Profil pengguna"
              title={`${user.nama} (${user.role})`}
              className="w-10 h-10 rounded-full bg-white text-[#6E0D14] hover:bg-[#F2E6E7] transition-colors flex items-center justify-center shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-[#6E0D14]"
            >
              <User className="w-5 h-5 stroke-[2]" />
            </Link>
          </div>
        </header>

        <main
          className={`flex-1 overflow-x-hidden px-3 py-3 pb-[max(1rem,env(safe-area-inset-bottom))] sm:px-5 sm:py-4 md:p-8 ${
            isDetailOpen ? "overflow-y-hidden" : "overflow-y-auto"
          }`}
        >
          <div className="mx-auto max-w-6xl space-y-3 md:space-y-5">
            {/* Desktop only: Section Pantau Status Laporan dipertahankan */}
            {/* <section className="hidden md:block rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
              <div className="flex flex-col justify-between gap-3.5 sm:flex-row sm:items-center sm:gap-4">
                <div className="flex items-start gap-3">
                  <div className="flex h-10 w-10 sm:h-11 sm:w-11 shrink-0 items-center justify-center rounded-xl border border-red-100 bg-red-50">
                    <Eye className="h-5 w-5 text-[#7A0C0C]" />
                  </div>
                  <div className="min-w-0">
                    <h2 className="text-base font-bold text-slate-800 sm:text-lg">Pantau Status Laporan</h2>
                    <p className="mt-0.5 sm:mt-1 text-xs sm:text-sm text-slate-500">Lihat perkembangan dan riwayat penanganan laporan yang telah kamu kirim.</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void muatLaporan(true)}
                  disabled={loading || refreshing}
                  className="inline-flex w-full sm:w-auto min-h-[44px] sm:min-h-10 items-center justify-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-4 py-2 text-sm font-semibold text-slate-700 transition hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-60 cursor-pointer"
                >
                  <RefreshCw className={`h-4 w-4 ${refreshing ? "animate-spin" : ""}`} />
                  Perbarui Data
                </button>
              </div>
            </section> */}

            {error && (
              <NetworkErrorAlert
                message={error}
                onRetry={() => void muatLaporan(true)}
                retrying={loading || refreshing}
                onDismiss={() => setError("")}
              />
            )}

            {/* Mobile: Ringkasan Statistik Laporan berbentuk Alur Progres (Total → Proses → Selesai / Ditolak) */}
            <section
              aria-label="Ringkasan Alur Status Laporan"
              className="md:hidden rounded-2xl border border-slate-200/90 bg-white p-2.5 shadow-xs sm:p-3.5"
            >
              <div className="mb-2 flex items-center justify-between gap-2 px-0.5">
                <span className="text-[11px] font-bold tracking-wide text-slate-600">
                  Alur Status Laporan
                </span>
              </div>

              <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,0.88fr)_auto_minmax(0,1.35fr)] items-stretch">
                {/* Tahap 1: Total Laporan */}
                <div className="flex min-w-0 flex-col items-center justify-center rounded-xl border border-blue-200/75 bg-blue-50/50 px-1.5 py-2 text-center sm:px-2.5 sm:py-2.5">
                  <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-blue-100 text-blue-600 sm:h-7 sm:w-7">
                    <FileText className="h-3.5 w-3.5" />
                  </span>
                  <p className="mt-1.5 text-base font-extrabold leading-none text-slate-900 tabular-nums sm:text-lg">
                    {statistik.total}
                  </p>
                  <p className="mt-1 text-[10px] font-semibold leading-tight text-blue-700 sm:text-[11px]">
                    Total Laporan
                  </p>
                </div>

                {/* Penghubung 1: Total Laporan → Proses */}
                <div
                  className="flex w-4 shrink-0 items-center justify-center sm:w-6"
                  aria-hidden="true"
                >
                  <svg
                    viewBox="0 0 20 12"
                    className="h-3 w-3.5 text-slate-300 sm:w-5"
                    fill="none"
                  >
                    <path
                      d="M1 6H17M13 2.5L17.5 6L13 9.5"
                      stroke="currentColor"
                      strokeWidth="1.75"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                </div>

                {/* Tahap 2: Proses */}
                <div className="flex min-w-0 flex-col items-center justify-center rounded-xl border border-amber-200/80 bg-amber-50/55 px-1.5 py-2 text-center sm:px-2.5 sm:py-2.5">
                  <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-amber-100 text-amber-600 sm:h-7 sm:w-7">
                    <Clock3 className="h-3.5 w-3.5" />
                  </span>
                  <p className="mt-1.5 text-base font-extrabold leading-none text-amber-700 tabular-nums sm:text-lg">
                    {statistik.aktif}
                  </p>
                  <p className="mt-1 text-[10px] font-semibold leading-tight text-amber-800 sm:text-[11px]">
                    Proses
                  </p>
                </div>

                {/* Penghubung 2: Percabangan Proses → Selesai / Ditolak */}
                <div
                  className="flex w-[18px] shrink-0 items-center self-stretch pr-0.5 sm:w-6"
                  aria-hidden="true"
                >
                  <span className="h-[1.5px] w-1.5 shrink-0 bg-slate-300 sm:w-2.5" />
                  <div className="flex h-[54%] flex-1 flex-col">
                    <div className="relative flex-1 rounded-tl-[4px] border-l-[1.5px] border-t-[1.5px] border-slate-300">
                      <span className="absolute -right-[1px] -top-[3.25px] h-[5px] w-[5px] rotate-45 border-r-[1.5px] border-t-[1.5px] border-emerald-500" />
                    </div>
                    <div className="relative flex-1 rounded-bl-[4px] border-b-[1.5px] border-l-[1.5px] border-slate-300">
                      <span className="absolute -bottom-[3.25px] -right-[1px] h-[5px] w-[5px] rotate-45 border-r-[1.5px] border-t-[1.5px] border-red-400" />
                    </div>
                  </div>
                </div>

                {/* Tahap 3: Hasil Akhir (Selesai / Ditolak) */}
                <div className="flex min-w-0 flex-col justify-between gap-1.5">
                  <div className="flex min-w-0 flex-1 items-center justify-between gap-1.5 rounded-xl border border-emerald-200/80 bg-emerald-50/55 px-2 py-1.5 sm:px-2.5 sm:py-2">
                    <div className="flex min-w-0 items-center gap-1.5">
                      <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-emerald-100 text-emerald-600 sm:h-6 sm:w-6 sm:rounded-lg">
                        <CheckCircle2 className="h-3 w-3 sm:h-3.5 sm:w-3.5" />
                      </span>
                      <span className="truncate text-[10.5px] font-semibold text-emerald-800 sm:text-xs">
                        Selesai
                      </span>
                    </div>
                    <span className="shrink-0 text-sm font-extrabold leading-none text-emerald-700 tabular-nums sm:text-base">
                      {statistik.selesai}
                    </span>
                  </div>

                  <div className="flex min-w-0 flex-1 items-center justify-between gap-1.5 rounded-xl border border-red-200/80 bg-red-50/55 px-2 py-1.5 sm:px-2.5 sm:py-2">
                    <div className="flex min-w-0 items-center gap-1.5">
                      <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-red-100 text-red-600 sm:h-6 sm:w-6 sm:rounded-lg">
                        <XCircle className="h-3 w-3 sm:h-3.5 sm:w-3.5" />
                      </span>
                      <span className="truncate text-[10.5px] font-semibold text-red-800 sm:text-xs">
                        Ditolak
                      </span>
                    </div>
                    <span className="shrink-0 text-sm font-extrabold leading-none text-red-700 tabular-nums sm:text-base">
                      {statistik.ditolak}
                    </span>
                  </div>
                </div>
              </div>
            </section>

            {/* Desktop only: 4 Card Statistik dipertahankan */}
            <section className="hidden md:grid md:grid-cols-2 gap-3 lg:grid-cols-4">
              {[
                { label: "Total Laporan", value: statistik.total, icon: FileText, color: "text-slate-700", bg: "bg-slate-100" },
                { label: "Proses", value: statistik.aktif, icon: Clock3, color: "text-amber-700", bg: "bg-amber-100" },
                { label: "Selesai", value: statistik.selesai, icon: CheckCircle2, color: "text-emerald-700", bg: "bg-emerald-100" },
                { label: "Ditolak", value: statistik.ditolak, icon: XCircle, color: "text-red-700", bg: "bg-red-100" },
              ].map((card) => {
                const Icon = card.icon;
                return (
                  <div key={card.label} className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xs font-medium text-slate-500 sm:text-sm">{card.label}</p>
                      <span className={`flex h-9 w-9 items-center justify-center rounded-xl ${card.bg}`}><Icon className={`h-4 w-4 ${card.color}`} /></span>
                    </div>
                    <p className="mt-2 text-2xl font-bold text-slate-800">{card.value}</p>
                  </div>
                );
              })}
            </section>

            <div className="space-y-3 md:space-y-5">
              <section className="min-w-0 rounded-2xl border border-slate-200/90 bg-white p-3 shadow-xs sm:p-4 md:border-slate-200 md:p-5 md:shadow-sm">
                <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 md:mb-3.5">
                  <div>
                    <h3 className="text-sm font-bold text-slate-800">Daftar Laporan</h3>
                    <p className="mt-0.5 text-[11px] text-slate-500 md:text-xs">{laporanTersaring.length} laporan ditemukan</p>
                  </div>
                  {(keyword || filterStatus !== "Semua" || filterKategori !== "Semua") && (
                    <button
                      type="button"
                      onClick={() => {
                        setKeyword("");
                        setFilterStatus("Semua");
                        setFilterKategori("Semua");
                        setCurrentPage(1);
                      }}
                      className="text-xs font-semibold text-[#7A0C0C] hover:underline cursor-pointer"
                    >
                      Reset Filter
                    </button>
                  )}
                </div>

                {/* Filter & Pencarian terintegrasi di dalam card Daftar Laporan */}
                <div className="mb-3 space-y-2 border-b border-slate-100 pb-3 md:mb-4 md:space-y-2.5 md:pb-4">
                  <label className="relative block">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                    <input
                      value={keyword}
                      onChange={(event) => {
                        setKeyword(event.target.value);
                        setCurrentPage(1);
                      }}
                      placeholder="Cari ID, lokasi, atau deskripsi..."
                      className="h-10 w-full rounded-xl border border-slate-200 bg-slate-50/70 pl-9 pr-3 text-sm outline-none transition focus:border-[#7A0C0C] focus:bg-white focus:ring-2 focus:ring-[#7A0C0C]/10"
                    />
                  </label>
                  <div className="grid grid-cols-2 gap-2 md:gap-2.5">
                    <div className="relative min-w-0">
                      <Filter className="pointer-events-none absolute left-2.5 md:left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                      <select
                        aria-label="Filter status laporan"
                        value={filterStatus}
                        onChange={(event) => {
                          setFilterStatus(event.target.value as typeof filterStatus);
                          setCurrentPage(1);
                        }}
                        className="h-9.5 md:h-10 w-full min-w-0 rounded-xl border border-slate-200 bg-slate-50/70 pl-8 pr-2 md:pr-2.5 text-xs md:text-sm text-slate-700 outline-none transition focus:border-[#7A0C0C] focus:bg-white cursor-pointer"
                      >
                        {STATUS_FILTERS.map((status) => (
                          <option key={status} value={status}>
                            {status === "Semua" ? "Semua Status" : status}
                          </option>
                        ))}
                      </select>
                    </div>
                    <select
                      aria-label="Filter kategori laporan"
                      value={filterKategori}
                      onChange={(event) => {
                        setFilterKategori(event.target.value as typeof filterKategori);
                        setCurrentPage(1);
                      }}
                      className="h-9.5 md:h-10 w-full min-w-0 rounded-xl border border-slate-200 bg-slate-50/70 px-2.5 md:px-3 text-xs md:text-sm text-slate-700 outline-none transition focus:border-[#7A0C0C] focus:bg-white cursor-pointer"
                    >
                      {KATEGORI_FILTERS.map((kategori) => (
                        <option key={kategori} value={kategori}>
                          {kategori === "Semua" ? "Semua Kategori" : kategori}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {loading ? (
                  <div className="flex flex-col items-center justify-center gap-2 py-10 md:py-12 text-slate-500">
                    <Loader2 className="h-7 w-7 animate-spin text-[#7A0C0C]" />
                    <p className="text-sm">Memuat laporan...</p>
                  </div>
                ) : laporanTersaring.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 px-4 py-8 md:py-10 text-center">
                    <FileText className="mx-auto h-8 w-8 text-slate-300" />
                    <p className="mt-3 text-sm font-semibold text-slate-600">
                      {laporanAktifList.length === 0
                        ? "Tidak ada laporan aktif"
                        : "Laporan tidak ditemukan"}
                    </p>
                    <p className="mt-1 text-xs text-slate-400">
                      {laporanAktifList.length === 0
                        ? "Semua laporan Anda telah selesai ditangani atau ditolak dan tersimpan di halaman Riwayat Laporan."
                        : "Belum ada laporan aktif yang sesuai dengan pencarian dan filter."}
                    </p>
                  </div>
                ) : (
                  <>
                    <div className="space-y-2.5 md:space-y-3 lg:max-h-[680px] lg:overflow-y-auto lg:pr-1">
                      {paginatedLaporan.map((item) => {
                        const active = laporanTerpilih === item.id_laporan;
                        return (
                          <article
                            key={item.id_laporan}
                            className={`rounded-xl border p-3 md:p-4 transition ${
                              active
                                ? "border-[#7A0C0C] bg-red-50/60 ring-1 ring-[#7A0C0C]/10"
                                : "border-slate-200 bg-white"
                            }`}
                          >
                            <div className="mb-1.5 md:mb-2 flex flex-wrap items-center justify-between gap-1.5 md:gap-2">
                              <span className={`rounded-full px-2.5 py-0.5 md:py-1 text-[11px] font-semibold ${item.kategori_laporan === "Fasilitas" ? "bg-blue-50 text-blue-700" : "bg-green-50 text-green-700"}`}>{item.kategori_laporan}</span>
                              <StatusBadge status={item.status_terkini} />
                            </div>
                            <p className="line-clamp-2 break-words text-[13px] leading-snug font-semibold text-slate-800 md:text-sm md:leading-normal">{item.deskripsi}</p>
                            <div className="mt-2 md:mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] md:text-xs text-slate-500">
                              <span className="inline-flex min-w-0 max-w-full items-center gap-1">
                                <MapPin className="h-3.5 w-3.5 shrink-0" />
                                <span className="truncate">{item.lokasi}</span>
                              </span>
                              <span className="inline-flex shrink-0 items-center gap-1">
                                <CalendarDays className="h-3.5 w-3.5 shrink-0" />
                                {formatTanggal(item.tanggal_buat)}
                              </span>
                            </div>
                            <div className="mt-2.5 flex items-center justify-between gap-2 border-t border-slate-100 pt-2.5 md:mt-0 md:block md:border-t-0 md:pt-0">
                              <p className="text-[11px] font-semibold text-slate-400 md:mt-2">ID Laporan: #{item.id_laporan}</p>
                              <div className="md:mt-3 md:flex md:justify-end md:border-t md:border-slate-100 md:pt-3">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setActivePhotoIndex(null);
                                    setLaporanTerpilih(item.id_laporan);
                                    setIsDetailOpen(true);
                                    void ensureDetailFotoLoaded(item);
                                  }}
                                  aria-label={`Detail laporan #${item.id_laporan}`}
                                  className="inline-flex min-h-8 md:min-h-10 shrink-0 items-center gap-1.5 md:gap-2 rounded-lg md:rounded-xl bg-[#7A0C0C] px-3 py-1.5 md:px-4 md:py-2 text-xs md:text-sm font-semibold text-white transition hover:bg-[#650909] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#7A0C0C] cursor-pointer"
                                >
                                  <Eye className="h-3.5 w-3.5 md:h-4 md:w-4" />
                                  Detail
                                </button>
                              </div>
                            </div>
                          </article>
                        );
                      })}
                    </div>

                    {/* Pagination Controls */}
                    {laporanTersaring.length > 0 && (
                      <div className="mt-3 pt-2.5 md:mt-4 md:pt-3 border-t border-slate-100 flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-slate-500">
                        <p>
                          Menampilkan {(safeCurrentPage - 1) * itemsPerPage + 1}–
                          {Math.min(safeCurrentPage * itemsPerPage, laporanTersaring.length)} dari{" "}
                          {laporanTersaring.length}
                        </p>

                        <div className="flex flex-wrap items-center justify-center gap-1">
                          <button
                            type="button"
                            onClick={() =>
                              setCurrentPage((p) => Math.max(Math.min(p, totalPages) - 1, 1))
                            }
                            disabled={safeCurrentPage === 1}
                            className="min-h-8 sm:min-h-0 px-2.5 py-1 rounded-lg border border-slate-200 bg-white text-slate-600 font-medium hover:bg-slate-50 disabled:opacity-40 transition-colors cursor-pointer text-xs"
                          >
                            Sebelumnya
                          </button>

                          {Array.from({ length: totalPages }, (_, i) => i + 1).map((p) => {
                            if (
                              totalPages > 5 &&
                              p !== 1 &&
                              p !== totalPages &&
                              Math.abs(p - safeCurrentPage) > 1
                            ) {
                              if (p === 2 || p === totalPages - 1) {
                                return (
                                  <span key={p} className="px-1 text-slate-400">
                                    ...
                                  </span>
                                );
                              }
                              return null;
                            }

                            return (
                              <button
                                key={p}
                                type="button"
                                onClick={() => setCurrentPage(p)}
                                className={`min-h-8 min-w-8 sm:min-h-0 sm:min-w-0 sm:w-6 sm:h-6 rounded-md font-bold text-xs transition-colors cursor-pointer flex items-center justify-center ${
                                  safeCurrentPage === p
                                    ? "bg-[#7A0C0C] text-white"
                                    : "border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                                }`}
                              >
                                {p}
                              </button>
                            );
                          })}

                          <button
                            type="button"
                            onClick={() =>
                              setCurrentPage((p) =>
                                Math.min(Math.min(p, totalPages) + 1, totalPages)
                              )
                            }
                            disabled={safeCurrentPage === totalPages}
                            className="min-h-8 sm:min-h-0 px-2.5 py-1 rounded-lg border border-slate-200 bg-white text-slate-600 font-medium hover:bg-slate-50 disabled:opacity-40 transition-colors cursor-pointer text-xs"
                          >
                            Selanjutnya
                          </button>
                        </div>
                      </div>
                    )}
                  </>
                )}
              </section>

            </div>
          </div>
        </main>
      </div>

      {/* Popup detail digunakan pada semua ukuran layar agar daftar tetap ringkas. */}
      <AnimatePresence>
        {isDetailOpen && laporanAktif && (
          <motion.div
            key="report-detail-backdrop"
            role="dialog"
            aria-modal="true"
            aria-label={`Detail Laporan #${laporanAktif.id_laporan}`}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            onClick={() => setIsDetailOpen(false)}
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-2.5 backdrop-blur-xs sm:p-6"
          >
            <motion.div
              key="report-detail-modal"
              initial={{ opacity: 0, y: 16, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 12, scale: 0.96 }}
              transition={{ type: "spring", stiffness: 320, damping: 28 }}
              onClick={(event) => event.stopPropagation()}
              className="flex max-h-[90dvh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-2xl sm:max-h-[82dvh] sm:rounded-3xl"
            >
              {/* Header Popup Sticky */}
              <div className="flex items-center justify-between gap-3 border-b border-slate-100 bg-white px-4 py-3.5 sm:px-5 sm:py-4 shrink-0">
                <div className="min-w-0">
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                    Detail Laporan #{laporanAktif.id_laporan}
                  </p>
                  <h3 className="truncate text-base font-bold text-slate-800">
                    Informasi Laporan
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setIsDetailOpen(false)}
                  aria-label="Tutup detail laporan"
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-slate-100 text-slate-600 transition-colors hover:bg-slate-200 hover:text-slate-900 cursor-pointer"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>

              {/* Body Scrollable */}
              <div className="flex-1 overflow-y-auto overscroll-contain p-4 sm:p-5">
                <DetailLaporanContent
                  laporanAktif={laporanAktif}
                  fotoLaporanAktif={fotoLaporanAktif}
                  loadingFoto={loadingFotoId === laporanAktif.id_laporan}
                  onSelectPhoto={setActivePhotoIndex}
                  hideHeader
                />
              </div>

              {/* Footer Popup */}
              <div className="border-t border-slate-100 bg-slate-50/80 px-4 py-3 sm:px-5 shrink-0 flex flex-col sm:flex-row items-stretch sm:items-center justify-end gap-2">
                {normalisasiStatus(laporanAktif.status_terkini) === "Terkirim" && (
                  <button
                    type="button"
                    onClick={() => {
                      const targetId = laporanAktif.id_laporan;
                      setIsDetailOpen(false);
                      router.push(`/ubah-pengajuan?id=${targetId}`);
                    }}
                    className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl border border-[#7A0C0C]/25 bg-red-50 px-4 py-2 text-sm font-semibold text-[#7A0C0C] transition hover:bg-red-100 cursor-pointer"
                  >
                    <Edit3 className="h-4 w-4" />
                    Ubah Pengajuan
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setIsDetailOpen(false)}
                  className="w-full sm:w-auto min-h-[42px] rounded-xl bg-[#7A0C0C] px-5 py-2 text-sm font-semibold text-white transition hover:bg-[#650909] cursor-pointer"
                >
                  Tutup
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      <ImagePreviewModal
        images={fotoLaporanAktif.map(getFotoUrl)}
        activeIndex={activePhotoIndex}
        onClose={() => setActivePhotoIndex(null)}
        onChangeIndex={setActivePhotoIndex}
      />
    </div>
  );
}

function DetailLaporanContent({
  laporanAktif,
  fotoLaporanAktif,
  loadingFoto = false,
  onSelectPhoto,
  hideHeader = false,
}: {
  laporanAktif: LaporanDenganTanggapan;
  fotoLaporanAktif: string[];
  loadingFoto?: boolean;
  onSelectPhoto: (index: number) => void;
  hideHeader?: boolean;
}) {
  return (
    <div className="space-y-5">
      {hideHeader ? (
        <div className="flex items-center justify-between gap-2 pb-1">
          <span className="text-xs font-medium text-slate-500">Status Terkini</span>
          <StatusBadge status={laporanAktif.status_terkini} />
        </div>
      ) : (
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">
              Detail Laporan #{laporanAktif.id_laporan}
            </p>
            <h3 className="mt-1 text-base font-bold text-slate-800">Informasi Laporan</h3>
          </div>
          <StatusBadge status={laporanAktif.status_terkini} />
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div>
          <p className="text-xs text-slate-400">Kategori</p>
          <p className="mt-1 text-sm font-semibold text-slate-700">{laporanAktif.kategori_laporan}</p>
        </div>
        <div>
          <p className="text-xs text-slate-400">Tanggal Kejadian</p>
          <p className="mt-1 text-sm font-semibold text-slate-700">{formatTanggal(laporanAktif.tanggal_kejadian)}</p>
        </div>
        <div className="sm:col-span-2">
          <p className="text-xs text-slate-400">Lokasi</p>
          <p className="mt-1 flex items-center gap-1.5 text-sm font-semibold text-slate-700">
            <MapPin className="h-4 w-4 text-[#7A0C0C]" />
            {laporanAktif.lokasi}
          </p>
        </div>
        <div className="sm:col-span-2">
          <p className="text-xs text-slate-400">Deskripsi</p>
          <p className="mt-1 whitespace-pre-wrap rounded-xl bg-slate-50 p-3 text-sm leading-relaxed text-slate-700">
            {laporanAktif.deskripsi}
          </p>
        </div>
        {loadingFoto && fotoLaporanAktif.length === 0 ? (
          <div className="sm:col-span-2">
            <p className="mb-2 text-xs text-slate-400">Foto Pendukung</p>
            <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-xs text-slate-500">
              <Loader2 className="h-4 w-4 animate-spin text-[#7A0C0C]" />
              <span>Memuat foto pendukung...</span>
            </div>
          </div>
        ) : fotoLaporanAktif.length > 0 && (
          <div className="sm:col-span-2">
            <p className="mb-2 text-xs text-slate-400">Foto Pendukung</p>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              {fotoLaporanAktif.map((foto, index) => (
                <button
                  type="button"
                  key={`${foto}-${index}`}
                  onClick={() => onSelectPhoto(index)}
                  className="text-left overflow-hidden rounded-xl border border-slate-200 bg-slate-50 hover:border-[#7A0C0C] transition-colors cursor-pointer"
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={getThumbnailFotoUrl(foto, 640)}
                    alt={`Foto pendukung laporan ${index + 1}`}
                    loading="lazy"
                    decoding="async"
                    className="max-h-64 w-full object-contain"
                    onError={(event) => {
                      event.currentTarget.style.display = "none";
                      const fallback = event.currentTarget.nextElementSibling;
                      if (fallback instanceof HTMLElement) fallback.style.display = "block";
                    }}
                  />
                  <p className="hidden p-3 text-center text-xs text-red-700">
                    Foto tidak dapat dimuat dari penyimpanan.
                  </p>
                  <p className="p-2 text-center text-xs text-[#7A0C0C]">Lihat foto</p>
                </button>
              ))}
            </div>
          </div>
        )}
        <div>
          <p className="text-xs text-slate-400">Tanggal Dibuat</p>
          <p className="mt-1 text-sm font-semibold text-slate-700">{formatTanggal(laporanAktif.tanggal_buat)}</p>
        </div>
        <div>
          <p className="text-xs text-slate-400">Terakhir Diperbarui</p>
          <p className="mt-1 text-sm font-semibold text-slate-700">{formatTanggal(laporanAktif.tanggal_rubah)}</p>
        </div>
      </div>

      <div className="border-t border-slate-100 pt-4">
        <div className="mb-3 flex items-center gap-2">
          <Clock3 className="h-4 w-4 text-[#7A0C0C]" />
          <h4 className="text-sm font-bold text-slate-800">Progres Penanganan</h4>
        </div>
        <ProgressStatus status={normalisasiStatus(laporanAktif.status_terkini)} />
      </div>

      <div className="border-t border-slate-100 pt-4">
        <div className="mb-3 flex items-center gap-2">
          <Clock3 className="h-4 w-4 text-[#7A0C0C]" />
          <h4 className="text-sm font-bold text-slate-800">Riwayat Perubahan Status</h4>
        </div>
        {laporanAktif.riwayat_status && laporanAktif.riwayat_status.length > 0 ? (
          <div className="relative ml-2 space-y-4 border-l-2 border-slate-200 pl-5">
            {[...laporanAktif.riwayat_status]
              .sort((a, b) => new Date(b.tanggal_merubah).getTime() - new Date(a.tanggal_merubah).getTime())
              .map((history: StatusLaporan) => {
                const config = STATUS_CONFIG[normalisasiStatus(history.status_laporan)];
                return (
                  <div key={history.id_status} className="relative">
                    <span className={`absolute -left-[27px] top-1 h-3 w-3 rounded-full border-2 border-white ${config.dot}`} />
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <StatusBadge status={history.status_laporan} />
                      <span className="text-xs text-slate-400">{formatTanggalWaktu(history.tanggal_merubah)}</span>
                    </div>
                  </div>
                );
              })}
          </div>
        ) : (
          <p className="rounded-xl bg-slate-50 p-3 text-xs text-slate-500">Belum ada riwayat perubahan status.</p>
        )}
      </div>

      <div className="border-t border-slate-100 pt-4">
        <h4 className="mb-2 text-sm font-bold text-slate-800">Tanggapan Admin</h4>
        {laporanAktif.pesan_tanggapan ? (
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm leading-relaxed text-amber-900">
            {laporanAktif.pesan_tanggapan}
          </div>
        ) : (
          <p className="rounded-xl bg-slate-50 p-3 text-xs text-slate-500">
            Belum ada tanggapan dari admin untuk laporan ini.
          </p>
        )}
      </div>
    </div>
  );
}
