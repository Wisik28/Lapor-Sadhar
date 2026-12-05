"use client";

import React, { useState, useMemo, useEffect, useCallback, useRef } from "react";
import { useRouter } from "next/navigation";
import AdminNavbar from "@/components/AdminNavbar";
import { AdminStatusBadge } from "@/components/AdminStatusBadge";
import { PriorityScoreBadge } from "@/components/priority/PriorityScoreBadge";
import PeriodFilter from "@/components/PeriodFilter";
import ImagePreviewModal from "@/components/ImagePreviewModal";
import { NetworkErrorAlert } from "@/components/NetworkErrorAlert";
import { useAdminProtection } from "@/lib/useAuth";
import {
  adminLaporanApi,
  type LaporanGroupDetail,
  type LaporanGroupMember,
} from "@/lib/api";
import type { PriorityLevel, SeverityLevel } from "@/lib/priorityApi";
import { formatUserFriendlyError } from "@/lib/networkError";
import {
  loadSeenReportIds,
  mergeSeenReportIds,
  persistSeenReportId,
  resolveAdminSeenKey,
} from "@/lib/adminSeenReports";
import { getFotoList, getFotoUrl, getThumbnailFotoUrl } from "@/lib/laporanPhoto";
import { LOKASI_KAMPUS_OPTIONS, resolveLokasiKampus } from "@/lib/laporanCampus";
import { isActiveLaporanStatus } from "@/lib/laporanStatus";
import { subscribeAdminNotificationSync } from "@/lib/notificationEvents";
import {
  getReporterIdentityLabel,
  resolveReporterRoleLabel,
} from "@/lib/reporterIdentity";
import {
  KATEGORI_LAPORAN_OPTIONS,
  getKategoriTextColorClass,
  getTransferTarget,
  isCampusScopedAdmin,
  isReadOnlyAdmin,
  isWakilRektorII,
  normalizeKategoriLaporan,
  resolveAdminUnit,
} from "@/lib/admin-positions";
import { useDebounce } from "@/hooks/useDebounce";
import {
  Inbox,
  Clock,
  Wrench,
  CheckCircle2,
  AlertCircle,
  Search,
  MapPin,
  Calendar,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Image as ImageIcon,
  X,
  RefreshCw,
  ArrowRightLeft,
  Loader2,
  Send,
  Layers,
  Users,
  ShieldAlert,
  Eye,
} from "lucide-react";

// Tipe Data Status Laporan di Dashboard
export type StatusLaporan =
  | "Terkirim"
  | "Diverifikasi"
  | "Diproses"
  | "Ditolak"
  | "Selesai";

const MONTH_NAMES: Record<string, string> = {
  Semua: "Semua Bulan",
  "01": "Januari",
  "02": "Februari",
  "03": "Maret",
  "04": "April",
  "05": "Mei",
  "06": "Juni",
  "07": "Juli",
  "08": "Agustus",
  "09": "September",
  "10": "Oktober",
  "11": "November",
  "12": "Desember",
};

const REPORT_TABLE_COLUMNS = [
  { label: "ID", alignRight: false },
  { label: "Prioritas", alignRight: false },
  { label: "Tanggal", alignRight: false },
  { label: "Pelapor", alignRight: false },
  { label: "Lokasi & Fasilitas", alignRight: false },
  { label: "Status", alignRight: false },
  { label: "Aksi", alignRight: true },
] as const;

const WR2_REPORT_TABLE_COLUMNS = [
  { label: "ID", alignRight: false },
  { label: "Prioritas", alignRight: false },
  { label: "Tanggal", alignRight: false },
  { label: "Pelapor", alignRight: false },
  { label: "Kategori Laporan", alignRight: false },
  { label: "Lokasi & Fasilitas", alignRight: false },
  { label: "Status", alignRight: false },
  { label: "Aksi", alignRight: true },
] as const;

export interface ReportItem {
  id: string; // ID Laporan (e.g. "001")
  idRaw: number;
  tanggal: string; // YYYY-MM-DD
  waktu: string; // HH:mm
  tanggalBuatRaw: string;
  pelaporNama: string;
  pelaporNim: string;
  pelaporRole: string;
  kategori: string;
  fasilitas: string;
  lokasi: string;
  kampus: string;
  deskripsi: string;
  status: StatusLaporan;
  prioritas: "Tinggi" | "Sedang" | "Rendah";
  priorityScore: number;
  priorityLevel: PriorityLevel;
  severityLevel: SeverityLevel;
  jumlahFoto: number;
  hasFoto: boolean;
  updatedKey: string;
  fotoList: string[];
  groupId: number | null;
  isGrouped: boolean;
  groupMemberCount: number;
  groupUniqueReporters: number;
  groupPrimaryLaporanId: number | null;
  isGroupEscalated: boolean;
  groupMemberIds: number[];
  similarityConfidence: number | null;
  similarityReason: string | null;
  groupMembers: LaporanGroupMember[];
  groupSearchIndex: string;
}

interface RawLaporanApiItem {
  id_laporan?: number | string;
  nim?: string;
  nama_pelapor?: string;
  tipe_user?: string;
  kategori_laporan?: string;
  deskripsi?: string;
  tanggal_kejadian?: string;
  tanggal_buat?: string;
  tanggal_rubah?: string | null;
  lokasi_kampus?: string | null;
  lokasi?: string;
  kategori_lokasi?: string;
  tingkat_keparahan?: string;
  skala_keparahan?: number;
  priority_score?: number | null;
  priority_level?: string | null;
  severity_level?: string | null;
  foto?: string | string[] | null;
  has_foto?: boolean;
  status_terkini?: string;
  status_laporan?: string;
  group_id?: number | null;
  is_grouped?: boolean;
  similar_count?: number;
  group_member_count?: number;
  group_unique_reporters?: number;
  group_primary_laporan_id?: number | null;
  is_group_escalated?: boolean;
  group_member_ids?: number[];
  similarity_confidence?: number | null;
  similarity_reason?: string | null;
}

// ── Helper Pemetaan Data dari Database ──────────────────────────────────────

function parseTanggalDanWaktu(rawDate?: string) {
  if (!rawDate) {
    return {
      tanggal: "2026-10-11",
      waktu: "00:00",
    };
  }

  const d = new Date(rawDate);
  if (Number.isNaN(d.getTime())) {
    const match = rawDate.match(
      /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T\s](\d{1,2}):(\d{1,2}))?/
    );
    if (match) {
      const year = match[1];
      const month = match[2].padStart(2, "0");
      const day = match[3].padStart(2, "0");
      const hours = (match[4] || "00").padStart(2, "0");
      const minutes = (match[5] || "00").padStart(2, "0");
      return {
        tanggal: `${year}-${month}-${day}`,
        waktu: `${hours}:${minutes}`,
      };
    }
    return {
      tanggal: rawDate,
      waktu: "00:00",
    };
  }

  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  const hours = String(d.getHours()).padStart(2, "0");
  const minutes = String(d.getMinutes()).padStart(2, "0");

  return {
    tanggal: `${year}-${month}-${day}`,
    waktu: `${hours}:${minutes}`,
  };
}

function formatReportId(id: number): string {
  return String(id).padStart(3, "0");
}

function parseLokasi(lokasi?: string, lokasiKampus?: string | null) {
  return {
    lokasiDisplay: lokasi || "Lokasi tidak dicantumkan",
    kampus: resolveLokasiKampus(lokasiKampus, lokasi),
  };
}

function extractFasilitas(item: RawLaporanApiItem): string {
  if (item.deskripsi) {
    const cleanDesk = item.deskripsi.replace(/^[\s\r\n]+/, "");
    const firstLine = cleanDesk.split(/[\r\n]+/)[0]?.trim();
    if (firstLine) {
      const firstSentence = firstLine.split(/[.!?]/)[0]?.trim() || firstLine;
      if (firstSentence.length > 0 && firstSentence.length <= 45) {
        return firstSentence;
      }
      if (firstSentence.length > 45) {
        return firstSentence.slice(0, 42).trim() + "...";
      }
    }
  }

  if (item.kategori_lokasi && item.kategori_lokasi !== "Tidak Diketahui") {
    return `${item.kategori_lokasi} (${item.kategori_laporan || "Fasilitas"})`;
  }

  return item.kategori_laporan ? `Laporan ${item.kategori_laporan}` : "Fasilitas Kampus";
}

function normalizeToDashboardStatus(val?: string | null): StatusLaporan {
  const s = (val || "Terkirim").trim().toLowerCase();
  if (s.includes("tolak")) return "Ditolak";
  if (s.includes("selesai")) return "Selesai";
  if (s.includes("proses") || s.includes("kerja")) return "Diproses";
  if (s.includes("verifikasi")) return "Diverifikasi";
  return "Terkirim";
}

function resolvePrioritas(
  tingkat?: string,
  skala?: number,
  priorityLevel?: string | null,
  isGroupEscalated?: boolean
): "Tinggi" | "Sedang" | "Rendah" {
  if (isGroupEscalated) {
    return "Tinggi";
  }
  const pl = (priorityLevel || "").toLowerCase();
  if (pl === "kritis" || pl === "tinggi") return "Tinggi";
  if (pl === "sedang") return "Sedang";
  if (pl === "rendah") return "Rendah";

  const t = (tingkat || "").toLowerCase();
  if (t === "berat" || t === "sangat tinggi" || (skala !== undefined && skala >= 3)) {
    return "Tinggi";
  }
  if (t === "sedang" || (skala !== undefined && skala === 2)) {
    return "Sedang";
  }
  return "Rendah";
}

function normalizePriorityLevel(
  rawLevel?: string | null,
  score?: number,
  isGroupEscalated?: boolean
): PriorityLevel {
  if (isGroupEscalated) return "kritis";
  const normalized = (rawLevel || "").toLowerCase();
  if (
    normalized === "kritis" ||
    normalized === "tinggi" ||
    normalized === "sedang" ||
    normalized === "rendah"
  ) {
    return normalized;
  }
  if (typeof score === "number") {
    if (score >= 81) return "kritis";
    if (score >= 61) return "tinggi";
    if (score >= 31) return "sedang";
    return "rendah";
  }
  return "sedang";
}

function normalizeSeverityLevel(
  rawSeverity?: string | null,
  isGroupEscalated?: boolean
): SeverityLevel {
  if (isGroupEscalated) return "berat";
  const normalized = (rawSeverity || "").toLowerCase();
  if (normalized === "berat" || normalized === "sedang" || normalized === "ringan") {
    return normalized;
  }
  return "sedang";
}

function formatDateTimeId(dateStr?: string | null): string {
  if (!dateStr) return "-";
  const d = new Date(dateStr);
  if (Number.isNaN(d.getTime())) return dateStr;
  return d.toLocaleString("id-ID", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export default function AdminDashboardPage() {
  const router = useRouter();

  // ── Auth Protection ──
  const { isLoading: authLoading, user: authUser } = useAdminProtection();

  // State Data Laporan dari Database
  const [reports, setReports] = useState<ReportItem[]>([]);
  const [loadingReports, setLoadingReports] = useState(true);
  const [fetchError, setFetchError] = useState<string | null>(null);

  // State Filter Periode (Tanggal, Bulan & Tahun) - default Semua agar seluruh data tampil
  const [selectedDay, setSelectedDay] = useState("Semua");
  const [selectedMonth, setSelectedMonth] = useState("Semua");
  const [selectedYear, setSelectedYear] = useState("Semua");

  const todayParts = useMemo(() => {
    const now = new Date();
    return {
      year: String(now.getFullYear()),
      month: String(now.getMonth() + 1).padStart(2, "0"),
      day: String(now.getDate()).padStart(2, "0"),
    };
  }, []);

  const isTodayFilterActive =
    selectedDay === todayParts.day &&
    selectedMonth === todayParts.month &&
    selectedYear === todayParts.year;

  const handleToggleTodayFilter = () => {
    if (isTodayFilterActive) {
      setSelectedDay("Semua");
      setSelectedMonth("Semua");
      setSelectedYear("Semua");
    } else {
      setSelectedDay(todayParts.day);
      setSelectedMonth(todayParts.month);
      setSelectedYear(todayParts.year);
    }
    setCurrentPage(1);
  };

  // State Filter & Pencarian Tabel
  const [searchTerm, setSearchTerm] = useState("");
  const debouncedSearchTerm = useDebounce(searchTerm, 500);
  const [filterLokasi, setFilterLokasi] = useState("Semua");
  const [filterKategori, setFilterKategori] = useState("Semua");
  const [filterStatus, setFilterStatus] = useState("Semua");
  const [filterBaca, setFilterBaca] = useState<"Semua" | "Sudah Dibaca" | "Belum Dibaca">("Semua");

  const isWR2 = useMemo(() => isWakilRektorII(authUser), [authUser]);
  const isReadOnly = useMemo(() => isReadOnlyAdmin(authUser), [authUser]);

  useEffect(() => {
    if (!authLoading && isReadOnly) {
      router.replace("/admin/prioritas");
    }
  }, [authLoading, isReadOnly, router]);
  const adminUnit = useMemo(() => resolveAdminUnit(authUser), [authUser]);
  const transferTarget = useMemo(
    () => (adminUnit ? getTransferTarget(adminUnit) : null),
    [adminUnit]
  );
  const showLocationFilter = useMemo(
    () => !isCampusScopedAdmin(authUser),
    [authUser]
  );
  const tableColumns = isWR2 ? WR2_REPORT_TABLE_COLUMNS : REPORT_TABLE_COLUMNS;

  // State Pagination
  const [currentPage, setCurrentPage] = useState(1);
  const itemsPerPage = 10;

  useEffect(() => {
    const timer = window.setTimeout(() => setCurrentPage(1), 0);
    return () => window.clearTimeout(timer);
  }, [
    debouncedSearchTerm,
    filterLokasi,
    filterKategori,
    filterStatus,
    filterBaca,
    selectedDay,
    selectedMonth,
    selectedYear,
  ]);

  // State Modal Detail & Pemindahan Kategori (BPS <-> BLU)
  const [selectedReport, setSelectedReport] = useState<ReportItem | null>(null);
  const [detailTab, setDetailTab] = useState<"utama" | "grup">("utama");
  const [previewGallery, setPreviewGallery] = useState<{
    images: string[];
    index: number;
    titlePrefix: string;
  } | null>(null);
  const [isTransferOpen, setIsTransferOpen] = useState(false);
  const [transferNote, setTransferNote] = useState("");
  const [transferLoading, setTransferLoading] = useState(false);
  const [transferError, setTransferError] = useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);

  // State Laporan "Terkirim" yang Sudah Pernah Dibuka oleh Admin
  const adminSeenKey = useMemo(() => resolveAdminSeenKey(authUser), [authUser]);
  const [seenReportIds, setSeenReportIds] = useState<Set<number>>(() => new Set());

  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => {
      if (active) {
        setSeenReportIds(loadSeenReportIds(adminSeenKey));
      }
    });

    adminLaporanApi
      .getSeenReportIds()
      .then((serverIds) => {
        if (active && serverIds.length > 0) {
          setSeenReportIds((prev) => mergeSeenReportIds(adminSeenKey, serverIds, prev));
        }
      })
      .catch(() => {
        // Fallback cache lokal saat offline atau server tidak dapat dijangkau
      });

    return () => {
      active = false;
    };
  }, [adminSeenKey]);

  const detailCacheRef = useRef<
    Record<
      number,
      {
        fotoList: string[];
        groupDetail: LaporanGroupDetail | null;
        updatedKey: string;
      }
    >
  >({});
  const [loadingDetailId, setLoadingDetailId] = useState<number | null>(null);

  const ensureReportDetailLoaded = useCallback(async (report: ReportItem) => {
    const needsPhoto = report.hasFoto && report.fotoList.length === 0;
    const needsGroupDetail =
      report.groupMemberCount > 1 &&
      !detailCacheRef.current[report.idRaw]?.groupDetail;

    if (!needsPhoto && !needsGroupDetail) {
      return;
    }

    const cached = detailCacheRef.current[report.idRaw];
    if (
      cached &&
      cached.updatedKey === report.updatedKey &&
      (!needsGroupDetail || cached.groupDetail !== null)
    ) {
      const mergedMembers = cached.groupDetail?.members ?? report.groupMembers;
      setReports((prev) =>
        prev.map((item) =>
          item.idRaw === report.idRaw
            ? {
                ...item,
                fotoList: cached.fotoList,
                jumlahFoto: cached.fotoList.length,
                groupMembers: mergedMembers,
                similarityConfidence:
                  cached.groupDetail?.similarity_confidence ?? item.similarityConfidence,
                similarityReason:
                  cached.groupDetail?.similarity_reason ?? item.similarityReason,
              }
            : item
        )
      );
      setSelectedReport((prev) =>
        prev && prev.idRaw === report.idRaw
          ? {
              ...prev,
              fotoList: cached.fotoList,
              jumlahFoto: cached.fotoList.length,
              groupMembers: mergedMembers,
              similarityConfidence:
                cached.groupDetail?.similarity_confidence ?? prev.similarityConfidence,
              similarityReason:
                cached.groupDetail?.similarity_reason ?? prev.similarityReason,
            }
          : prev
      );
      return;
    }

    setLoadingDetailId(report.idRaw);
    try {
      const detail = await adminLaporanApi.getById(report.idRaw);
      if (detail) {
        const fetchedFotoList = getFotoList(detail.foto);
        const fetchedGroupDetail = detail.group ?? null;
        detailCacheRef.current[report.idRaw] = {
          fotoList: fetchedFotoList,
          groupDetail: fetchedGroupDetail,
          updatedKey: report.updatedKey,
        };
        const fetchedMembers = fetchedGroupDetail?.members ?? report.groupMembers;
        setReports((prev) =>
          prev.map((item) =>
            item.idRaw === report.idRaw
              ? {
                  ...item,
                  fotoList: fetchedFotoList,
                  jumlahFoto: fetchedFotoList.length,
                  hasFoto: fetchedFotoList.length > 0,
                  groupMembers: fetchedMembers,
                  similarityConfidence:
                    fetchedGroupDetail?.similarity_confidence ?? item.similarityConfidence,
                  similarityReason:
                    fetchedGroupDetail?.similarity_reason ?? item.similarityReason,
                }
              : item
          )
        );
        setSelectedReport((prev) =>
          prev && prev.idRaw === report.idRaw
            ? {
                ...prev,
                fotoList: fetchedFotoList,
                jumlahFoto: fetchedFotoList.length,
                hasFoto: fetchedFotoList.length > 0,
                groupMembers: fetchedMembers,
                groupMemberCount:
                  fetchedGroupDetail?.total_laporan_count ?? prev.groupMemberCount,
                groupUniqueReporters:
                  fetchedGroupDetail?.unique_reporter_count ?? prev.groupUniqueReporters,
                isGroupEscalated:
                  fetchedGroupDetail?.is_escalated ?? prev.isGroupEscalated,
                similarityConfidence:
                  fetchedGroupDetail?.similarity_confidence ?? prev.similarityConfidence,
                similarityReason:
                  fetchedGroupDetail?.similarity_reason ?? prev.similarityReason,
              }
            : prev
        );
      }
    } catch {
      // Tetap tampilkan detail laporan tanpa memblokir modal jika detail gagal diambil
    } finally {
      setLoadingDetailId((current) =>
        current === report.idRaw ? null : current
      );
    }
  }, []);

  useEffect(() => {
    if (!selectedReport) {
      return;
    }
    const needsPhoto = selectedReport.hasFoto && selectedReport.fotoList.length === 0;
    const needsGroupDetail =
      selectedReport.groupMemberCount > 1 &&
      !detailCacheRef.current[selectedReport.idRaw]?.groupDetail;
    if (!needsPhoto && !needsGroupDetail) {
      return;
    }
    void ensureReportDetailLoaded(selectedReport);
  }, [selectedReport, ensureReportDetailLoaded]);

  const handleOpenDetailModal = useCallback(
    (report: ReportItem) => {
      setSelectedReport(report);
      setDetailTab("utama");
      setPreviewGallery(null);
      setIsTransferOpen(false);
      setTransferNote("");
      setTransferError(null);
      const idsToMark = report.groupMemberIds.length > 0 ? report.groupMemberIds : [report.idRaw];
      setSeenReportIds((prev) => {
        let next = prev;
        for (const id of idsToMark) {
          next = persistSeenReportId(adminSeenKey, id, next);
        }
        return next;
      });
      for (const id of idsToMark) {
        void adminLaporanApi.markReportSeen(id).catch(() => {});
      }
      void ensureReportDetailLoaded(report);
    },
    [adminSeenKey, ensureReportDetailLoaded]
  );

  const handleCloseDetailModal = useCallback(() => {
    if (transferLoading) return;
    setSelectedReport(null);
    setDetailTab("utama");
    setPreviewGallery(null);
    setIsTransferOpen(false);
    setTransferNote("");
    setTransferError(null);
  }, [transferLoading]);

  const handleNavigateToMemberDetail = useCallback(
    (memberId: number) => {
      if (transferLoading) return;
      handleCloseDetailModal();
      const query = new URLSearchParams({
        id: String(memberId),
      });
      router.push(`/admin/ubah-status?${query.toString()}`);
    },
    [transferLoading, handleCloseDetailModal, router]
  );

  const canTransferSelected = Boolean(
    !isReadOnly &&
      transferTarget &&
      selectedReport &&
      isActiveLaporanStatus(selectedReport.status)
  );

  // Authenticated Admin User
  const adminUser = useMemo(() => {
    return {
      nama: authUser?.nama || "Admin",
      role:
        authUser?.jabatan_label ||
        authUser?.role_detail ||
        "Admin Pengelola Sarpras",
    };
  }, [authUser]);

  // ── Fetch Data Laporan dari Database ──
  const fetchReports = useCallback(async (silent = false) => {
    if (!silent) {
      setLoadingReports(true);
      setFetchError(null);
    }
    try {
      const res = await adminLaporanApi.getAll({ include_foto: false });
      const rawData: RawLaporanApiItem[] = Array.isArray(res)
        ? res
        : Array.isArray(res?.data)
        ? res.data
        : Array.isArray(res?.laporan)
        ? res.laporan
        : [];

      const mapped: ReportItem[] = rawData.map((item) => {
        const idRaw = Number(item.id_laporan || 0);
        const tanggalBuatRaw = item.tanggal_buat || item.tanggal_kejadian || "";
        const { tanggal, waktu } = parseTanggalDanWaktu(tanggalBuatRaw);
        const { lokasiDisplay, kampus } = parseLokasi(item.lokasi, item.lokasi_kampus);
        const updatedKey = String(
          item.tanggal_rubah ?? item.tanggal_buat ?? item.tanggal_kejadian ?? ""
        );
        const cached = detailCacheRef.current[idRaw];
        let fotoList = getFotoList(item.foto);
        if (fotoList.length > 0) {
          detailCacheRef.current[idRaw] = {
            fotoList,
            groupDetail: cached?.updatedKey === updatedKey ? cached.groupDetail : null,
            updatedKey,
          };
        } else if (cached && cached.updatedKey === updatedKey) {
          fotoList = cached.fotoList;
        } else if (cached && cached.updatedKey !== updatedKey) {
          delete detailCacheRef.current[idRaw];
        }
        const hasFoto = Boolean(item.has_foto) || fotoList.length > 0;
        const status = normalizeToDashboardStatus(
          item.status_terkini || item.status_laporan
        );
        const fasilitas = extractFasilitas(item);

        const pelaporNim = String(item.nim || "-");
        const pelaporRole = resolveReporterRoleLabel(pelaporNim, item.tipe_user);

        const groupId = item.group_id ? Number(item.group_id) : null;
        const rawGroupCount = Number(
          item.group_member_count ?? item.similar_count ?? 1
        );
        const groupMemberCount = Number.isFinite(rawGroupCount) && rawGroupCount > 1 ? rawGroupCount : 1;
        const rawUniqueReporters = Number(item.group_unique_reporters ?? 1);
        const groupUniqueReporters =
          Number.isFinite(rawUniqueReporters) && rawUniqueReporters > 1
            ? rawUniqueReporters
            : 1;
        const isGroupEscalated = Boolean(item.is_group_escalated);
        const groupPrimaryLaporanId = item.group_primary_laporan_id
          ? Number(item.group_primary_laporan_id)
          : null;
        const groupMemberIds = Array.isArray(item.group_member_ids) && item.group_member_ids.length > 0
          ? item.group_member_ids.map((id) => Number(id)).filter((id) => id > 0)
          : [idRaw];

        const fallbackScore = isGroupEscalated
          ? 100
          : item.skala_keparahan && item.skala_keparahan >= 4
            ? 75
            : item.skala_keparahan === 3
              ? 60
              : item.skala_keparahan === 2
                ? 45
                : 25;
        const priorityScore =
          typeof item.priority_score === "number" && Number.isFinite(item.priority_score)
            ? item.priority_score
            : fallbackScore;
        const priorityLevel = normalizePriorityLevel(
          item.priority_level,
          priorityScore,
          isGroupEscalated
        );
        const severityLevel = normalizeSeverityLevel(
          item.severity_level,
          isGroupEscalated
        );

        const cachedGroupMembers =
          cached && cached.updatedKey === updatedKey && cached.groupDetail?.members
            ? cached.groupDetail.members
            : [];

        return {
          id: formatReportId(idRaw),
          idRaw,
          tanggal,
          waktu,
          tanggalBuatRaw,
          pelaporNama: item.nama_pelapor || "Civitas USD",
          pelaporNim,
          pelaporRole,
          kategori: item.kategori_laporan || "Fasilitas",
          fasilitas,
          lokasi: lokasiDisplay,
          kampus,
          deskripsi: item.deskripsi || "-",
          status,
          prioritas: resolvePrioritas(
            item.tingkat_keparahan,
            item.skala_keparahan,
            priorityLevel,
            isGroupEscalated
          ),
          priorityScore,
          priorityLevel,
          severityLevel,
          jumlahFoto: fotoList.length,
          hasFoto,
          updatedKey,
          fotoList,
          groupId,
          isGrouped: groupMemberCount > 1,
          groupMemberCount,
          groupUniqueReporters,
          groupPrimaryLaporanId,
          isGroupEscalated,
          groupMemberIds,
          similarityConfidence:
            typeof item.similarity_confidence === "number"
              ? item.similarity_confidence
              : null,
          similarityReason: item.similarity_reason ?? null,
          groupMembers: cachedGroupMembers,
          groupSearchIndex: [
            formatReportId(idRaw),
            String(idRaw),
            item.nama_pelapor || "",
            pelaporNim,
            fasilitas,
            item.kategori_laporan || "",
            kampus,
            lokasiDisplay,
            item.deskripsi || "",
          ]
            .join(" ")
            .toLowerCase(),
        };
      });

      setReports(mapped);
      setFetchError(null);

      // Sinkronkan modal detail bila status laporan berubah (atau tutup otomatis jika berpindah ke Riwayat)
      setSelectedReport((prev) => {
        if (!prev) return null;
        const updated = mapped.find((item) => item.idRaw === prev.idRaw);
        if (!updated || !isActiveLaporanStatus(updated.status)) {
          return null;
        }
        return {
          ...updated,
          fotoList: updated.fotoList.length > 0 ? updated.fotoList : prev.fotoList,
          jumlahFoto:
            updated.fotoList.length > 0 ? updated.fotoList.length : prev.jumlahFoto,
          groupMembers:
            updated.groupMembers.length > 0 ? updated.groupMembers : prev.groupMembers,
        };
      });
    } catch (err: unknown) {
      if (!silent) {
        setFetchError(
          formatUserFriendlyError(
            err,
            "load",
            "Gagal memuat data laporan. Silakan coba lagi."
          )
        );
      }
    } finally {
      if (!silent) {
        setLoadingReports(false);
      }
    }
  }, []);

  useEffect(() => {
    if (authLoading || !authUser || isReadOnly) {
      return;
    }

    let active = true;
    Promise.resolve().then(() => {
      if (active) {
        void fetchReports();
      }
    });

    const handleVisibilityOrFocus = () => {
      if (document.visibilityState === "visible") {
        void fetchReports(true);
      }
    };

    const unsubscribeSync = subscribeAdminNotificationSync((reason) => {
      if (reason === "read_updated") return;
      void fetchReports(true);
    });

    document.addEventListener("visibilitychange", handleVisibilityOrFocus);
    window.addEventListener("focus", handleVisibilityOrFocus);

    return () => {
      active = false;
      unsubscribeSync();
      document.removeEventListener("visibilitychange", handleVisibilityOrFocus);
      window.removeEventListener("focus", handleVisibilityOrFocus);
    };
  }, [authLoading, authUser, isReadOnly, fetchReports]);

  const handleConfirmTransfer = useCallback(async () => {
    if (!selectedReport || !transferTarget) return;

    setTransferLoading(true);
    setTransferError(null);
    try {
      const res = await adminLaporanApi.transferKategori(
        selectedReport.idRaw,
        transferTarget.targetKategori,
        transferNote
      );

      const movedId = selectedReport.idRaw;
      const movedCode = selectedReport.id;
      setSelectedReport(null);
      setDetailTab("utama");
      setPreviewGallery(null);
      setIsTransferOpen(false);
      setTransferNote("");
      setReports((prev) => prev.filter((item) => item.idRaw !== movedId));
      setActionSuccess(
        res?.message ||
          `Laporan #${movedCode} berhasil dipindahkan ke Admin ${transferTarget.targetUnit} (${transferTarget.targetKategori}).`
      );
      void fetchReports();
    } catch (err: unknown) {
      setTransferError(
        formatUserFriendlyError(
          err,
          "action",
          "Gagal memindahkan laporan ke unit tujuan. Silakan coba lagi."
        )
      );
    } finally {
      setTransferLoading(false);
    }
  }, [selectedReport, transferTarget, transferNote, fetchReports]);

  // Pemisahan dinamis: Dashboard hanya menampilkan laporan aktif (Terkirim, Diverifikasi, Diproses)
  // dengan pengelompokan 1 baris representatif per grup laporan serupa.
  const activeReports = useMemo(() => {
    const rawActive = reports.filter((item) => isActiveLaporanStatus(item.status));

    const groupedBuckets = new Map<number, ReportItem[]>();
    const ungrouped: ReportItem[] = [];

    for (const item of rawActive) {
      if (item.groupId !== null && item.groupId > 0) {
        const bucket = groupedBuckets.get(item.groupId) ?? [];
        bucket.push(item);
        groupedBuckets.set(item.groupId, bucket);
      } else {
        ungrouped.push(item);
      }
    }

    const collapsed: ReportItem[] = [...ungrouped];

    for (const [, members] of groupedBuckets.entries()) {
      const sortedMembers = [...members].sort((a, b) => {
        const dateCmp = `${a.tanggal} ${a.waktu}`.localeCompare(`${b.tanggal} ${b.waktu}`);
        if (dateCmp !== 0) return dateCmp;
        return a.idRaw - b.idRaw;
      });

      const primary =
        sortedMembers.find(
          (m) => m.groupPrimaryLaporanId !== null && m.idRaw === m.groupPrimaryLaporanId
        ) ?? sortedMembers[0];

      const mergedMemberIds = Array.from(
        new Set([
          ...primary.groupMemberIds,
          ...sortedMembers.map((m) => m.idRaw),
        ])
      ).sort((a, b) => a - b);

      const memberCount = Math.max(
        primary.groupMemberCount,
        sortedMembers.length,
        mergedMemberIds.length
      );
      const uniqueReporters = Math.max(
        primary.groupUniqueReporters,
        new Set(sortedMembers.map((m) => m.pelaporNim).filter(Boolean)).size
      );
      const isGroupEscalated =
        primary.isGroupEscalated || sortedMembers.some((m) => m.isGroupEscalated);
      const maxPriorityScore = Math.max(
        ...sortedMembers.map((m) => m.priorityScore),
        isGroupEscalated ? 100 : 0
      );
      const effectivePriorityLevel = normalizePriorityLevel(
        primary.priorityLevel,
        maxPriorityScore,
        isGroupEscalated
      );
      const effectiveSeverityLevel = normalizeSeverityLevel(
        primary.severityLevel,
        isGroupEscalated
      );

      const fallbackMembers: LaporanGroupMember[] = sortedMembers.map((m) => ({
        id_laporan: m.idRaw,
        is_primary: m.idRaw === primary.idRaw,
        nim: m.pelaporNim,
        nama_pelapor: m.pelaporNama,
        tipe_user: m.pelaporRole,
        kategori_laporan: m.kategori,
        deskripsi: m.deskripsi,
        lokasi_kampus: m.kampus,
        lokasi: m.lokasi,
        tanggal_buat: m.tanggalBuatRaw || `${m.tanggal} ${m.waktu}`,
        foto: m.fotoList.length > 0 ? m.fotoList : null,
        status_terkini: m.status,
        similarity_confidence: m.similarityConfidence,
        similarity_reason: m.similarityReason,
      }));

      const groupMembers =
        primary.groupMembers.length >= sortedMembers.length
          ? primary.groupMembers
          : fallbackMembers;

      collapsed.push({
        ...primary,
        isGrouped: memberCount > 1,
        groupMemberCount: memberCount,
        groupUniqueReporters: uniqueReporters,
        isGroupEscalated,
        priorityScore: maxPriorityScore,
        priorityLevel: effectivePriorityLevel,
        severityLevel: effectiveSeverityLevel,
        prioritas: resolvePrioritas(
          undefined,
          undefined,
          effectivePriorityLevel,
          isGroupEscalated
        ),
        groupMemberIds: mergedMemberIds,
        groupMembers,
        groupSearchIndex: sortedMembers.map((m) => m.groupSearchIndex).join(" "),
      });
    }

    // Urutkan laporan tereskalasi / prioritas tertinggi di atas, lalu terbaru
    return collapsed.sort((a, b) => {
      if (a.isGroupEscalated !== b.isGroupEscalated) {
        return a.isGroupEscalated ? -1 : 1;
      }
      if (a.priorityScore !== b.priorityScore) {
        return b.priorityScore - a.priorityScore;
      }
      const dateCmp = `${b.tanggal} ${b.waktu}`.localeCompare(`${a.tanggal} ${a.waktu}`);
      if (dateCmp !== 0) return dateCmp;
      return b.idRaw - a.idRaw;
    });
  }, [reports]);

  // Filter Data Laporan Aktif Sesuai Periode Tanggal, Bulan & Tahun serta Filter Tabel
  const filteredReports = useMemo(() => {
    return activeReports.filter((item) => {
      // 1. Filter Periode (Tanggal, Bulan & Tahun pada item.tanggal YYYY-MM-DD)
      const [itemYear, itemMonth, itemDay] = item.tanggal.split("-");
      const matchesDay =
        selectedDay === "Semua" || itemDay === selectedDay;
      const matchesMonth =
        selectedMonth === "Semua" || itemMonth === selectedMonth;
      const matchesYear =
        selectedYear === "Semua" || itemYear === selectedYear;

      // 2. Pencarian (ID laporan, seluruh ID anggota grup, pelapor, fasilitas, atau lokasi)
      const searchLower = debouncedSearchTerm.toLowerCase();
      const matchesSearch =
        debouncedSearchTerm === "" ||
        item.id.toLowerCase().includes(searchLower) ||
        String(item.idRaw).includes(searchLower) ||
        item.pelaporNama.toLowerCase().includes(searchLower) ||
        item.pelaporNim.toLowerCase().includes(searchLower) ||
        item.fasilitas.toLowerCase().includes(searchLower) ||
        item.kategori.toLowerCase().includes(searchLower) ||
        item.kampus.toLowerCase().includes(searchLower) ||
        item.lokasi.toLowerCase().includes(searchLower) ||
        item.groupSearchIndex.includes(searchLower);

      // 3. Filter Lokasi Kampus (hanya aktif untuk admin lintas semua kampus)
      const matchesLokasi =
        !showLocationFilter ||
        filterLokasi === "Semua" ||
        item.kampus === filterLokasi ||
        item.lokasi.toLowerCase().includes(filterLokasi.toLowerCase());

      // 4. Filter Kategori Laporan (khusus Wakil Rektor II)
      const matchesKategori =
        !isWR2 ||
        filterKategori === "Semua" ||
        normalizeKategoriLaporan(item.kategori) === filterKategori;

      // 5. Filter Status
      const matchesStatus =
        filterStatus === "Semua" || item.status === filterStatus;

      // 6. Filter Status Baca (Semua / Sudah Dibaca / Belum Dibaca)
      const isUnread =
        item.status === "Terkirim" && !seenReportIds.has(item.idRaw);
      const matchesBaca =
        filterBaca === "Semua" ||
        (filterBaca === "Belum Dibaca" ? isUnread : !isUnread);

      return (
        matchesDay &&
        matchesMonth &&
        matchesYear &&
        matchesSearch &&
        matchesLokasi &&
        matchesKategori &&
        matchesStatus &&
        matchesBaca
      );
    });
  }, [
    activeReports,
    selectedDay,
    selectedMonth,
    selectedYear,
    debouncedSearchTerm,
    showLocationFilter,
    filterLokasi,
    isWR2,
    filterKategori,
    filterStatus,
    filterBaca,
    seenReportIds,
  ]);

  // Laporan aktif pada periode terpilih (untuk menghitung metrik KPI laporan aktif periode tersebut)
  const periodReports = useMemo(() => {
    return activeReports.filter((item) => {
      const [itemYear, itemMonth, itemDay] = item.tanggal.split("-");
      const matchesDay =
        selectedDay === "Semua" || itemDay === selectedDay;
      const matchesMonth =
        selectedMonth === "Semua" || itemMonth === selectedMonth;
      const matchesYear =
        selectedYear === "Semua" || itemYear === selectedYear;
      return matchesDay && matchesMonth && matchesYear;
    });
  }, [activeReports, selectedDay, selectedMonth, selectedYear]);

  // Hitung Data Pagination
  const totalPages = Math.ceil(filteredReports.length / itemsPerPage) || 1;
  const safeCurrentPage = Math.min(currentPage, totalPages);
  const startIndex = (safeCurrentPage - 1) * itemsPerPage;
  const currentReports = filteredReports.slice(
    startIndex,
    startIndex + itemsPerPage
  );

  // Reset Semua Filter
  const handleResetFilter = () => {
    setSearchTerm("");
    setFilterLokasi("Semua");
    setFilterKategori("Semua");
    setFilterStatus("Semua");
    setFilterBaca("Semua");
    setSelectedDay("Semua");
    setSelectedMonth("Semua");
    setSelectedYear("Semua");
    setCurrentPage(1);
  };

  // Ringkasan KPI Counts Laporan Aktif pada Periode yang Dipilih
  const totalPeriodCount = periodReports.length;
  const terkirimCount = periodReports.filter((r) => r.status === "Terkirim").length;
  const unreadTerkirimCount = useMemo(
    () =>
      filteredReports.filter(
        (r) => r.status === "Terkirim" && !seenReportIds.has(r.idRaw)
      ).length,
    [filteredReports, seenReportIds]
  );
  const diverifikasiCount = periodReports.filter(
    (r) => r.status === "Diverifikasi"
  ).length;
  const diprosesCount = periodReports.filter((r) => r.status === "Diproses").length;

  const periodLabel = useMemo(() => {
    if (selectedDay === "Semua" && selectedMonth === "Semua" && selectedYear === "Semua") {
      return "Semua Periode";
    }
    const dayNum = selectedDay !== "Semua" ? String(Number(selectedDay)) : null;
    const monthText = selectedMonth !== "Semua" ? (MONTH_NAMES[selectedMonth] || selectedMonth) : null;
    const yearText = selectedYear !== "Semua" ? selectedYear : null;

    if (isTodayFilterActive && dayNum && monthText && yearText) {
      return `Hari Ini (${dayNum} ${monthText} ${yearText})`;
    }
    if (dayNum && monthText && yearText) return `${dayNum} ${monthText} ${yearText}`;
    if (dayNum && monthText) return `${dayNum} ${monthText}`;
    if (dayNum && yearText) return `Tanggal ${dayNum}, ${yearText}`;
    if (dayNum) return `Tanggal ${dayNum}`;
    if (monthText && yearText) return `${monthText} ${yearText}`;
    if (monthText) return monthText;
    return `Semua Bulan ${yearText}`;
  }, [isTodayFilterActive, selectedDay, selectedMonth, selectedYear]);

  // Helper Badge Status terpadu (konsisten dengan /admin/prioritas)
  const getStatusBadge = (status: StatusLaporan) => (
    <AdminStatusBadge status={status} />
  );

  if (!authLoading && isReadOnly) {
    return null;
  }

  return (
    <>
      {/* Auth Loading State */}
      {authLoading && (
        <div className="flex h-screen w-full items-center justify-center bg-[#F3F4F6]">
          <div className="flex flex-col items-center gap-3">
            <div className="w-8 h-8 border-4 border-[#7A0C0C]/20 border-t-[#7A0C0C] rounded-full animate-spin" />
            <p className="text-slate-600 text-sm font-medium">
              Memeriksa autentikasi admin...
            </p>
          </div>
        </div>
      )}

      {!authLoading && (
        <div className="min-h-screen w-full bg-[#F8F9FA] text-slate-800 flex flex-col font-sans antialiased">
          {/* ------------------------------------------------------------- */}
          {/* 1. TOP NAVBAR ADMIN */}
          {/* ------------------------------------------------------------- */}
          <AdminNavbar
            adminName={adminUser.nama}
            adminRole={adminUser.role}
          />

          {/* ------------------------------------------------------------- */}
          {/* 2. MAIN CONTENT AREA */}
          {/* ------------------------------------------------------------- */}
          <main className="flex-1 w-full max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-6 sm:space-y-8">
            {/* Banner Notifikasi Error jika Gagal Fetch */}
            {fetchError && (
              <NetworkErrorAlert
                message={fetchError}
                onRetry={() => void fetchReports()}
                retrying={loadingReports}
                onDismiss={() => setFetchError(null)}
              />
            )}

            {/* Banner Notifikasi Sukses Pemindahan Kategori */}
            {actionSuccess && (
              <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-2xl flex items-center justify-between gap-3 text-xs sm:text-sm text-emerald-800 shadow-2xs">
                <div className="flex items-center gap-2.5">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span className="font-medium">{actionSuccess}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setActionSuccess(null)}
                  aria-label="Tutup notifikasi"
                  className="p-1 rounded-lg text-emerald-600 hover:bg-emerald-100 transition-colors shrink-0 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            )}

            {/* ------------------------------------------------------------- */}
            {/* 3. KARTU RINGKASAN STATUS LAPORAN AKTIF (TOTAL AKTIF + 3 STATUS) */}
            {/* ------------------------------------------------------------- */}
            <section
              aria-label="Kartu Ringkasan Laporan Aktif"
              className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4"
            >
              {/* Card 1: TOTAL LAPORAN AKTIF PERIODE */}
              <div className="bg-white rounded-2xl p-4 border border-slate-200/80 shadow-2xs hover:shadow-xs transition-shadow relative overflow-hidden group">
                <div className="flex items-start justify-between">
                  <div>
                    <p className="text-[11px] font-bold text-gray-500 uppercase tracking-wider">
                      Total Laporan Aktif
                    </p>
                    <h3 className="text-2xl sm:text-3xl font-extrabold text-gray-900 mt-1.5 tracking-tight">
                      {totalPeriodCount}
                    </h3>
                  </div>
                  <div className="w-9 h-9 rounded-xl bg-gray-100 flex items-center justify-center text-gray-700 group-hover:scale-105 transition-transform shrink-0">
                    <Inbox className="w-4 h-4" />
                  </div>
                </div>
                <div className="mt-3 pt-2.5 border-t border-gray-100 flex items-center justify-between text-[11px]">
                  <span className="text-gray-400 truncate">Periode ini</span>
                  <span className="inline-flex items-center text-gray-700 font-bold shrink-0">
                    100% Aktif
                  </span>
                </div>
              </div>

              {/* Card 2: Terkirim */}
              <div className="bg-white rounded-2xl p-4 border border-blue-100 shadow-2xs hover:shadow-xs transition-shadow relative overflow-hidden group">
                <div className="flex items-start justify-between">
                  <div>
                    <p className="text-[11px] font-bold text-blue-600 uppercase tracking-wider">
                      Terkirim
                    </p>
                    <h3 className="text-2xl sm:text-3xl font-extrabold text-blue-600 mt-1.5 tracking-tight">
                      {terkirimCount}
                    </h3>
                  </div>
                  <div className="w-9 h-9 rounded-xl bg-blue-50 flex items-center justify-center text-[#3B82F6] group-hover:scale-105 transition-transform shrink-0">
                    <Inbox className="w-4 h-4" />
                  </div>
                </div>
                <div className="mt-3 pt-2.5 border-t border-blue-50 flex items-center justify-between text-[11px]">
                  <span className="text-gray-400 truncate">Belum ditangani</span>
                  <span className="inline-flex items-center text-blue-600 font-bold shrink-0">
                    {totalPeriodCount > 0
                      ? Math.round((terkirimCount / totalPeriodCount) * 100)
                      : 0}
                    %
                  </span>
                </div>
              </div>

              {/* Card 3: Diverifikasi */}
              <div className="bg-white rounded-2xl p-4 border border-indigo-100 shadow-2xs hover:shadow-xs transition-shadow relative overflow-hidden group">
                <div className="flex items-start justify-between">
                  <div>
                    <p className="text-[11px] font-bold text-indigo-600 uppercase tracking-wider">
                      Diverifikasi
                    </p>
                    <h3 className="text-2xl sm:text-3xl font-extrabold text-indigo-600 mt-1.5 tracking-tight">
                      {diverifikasiCount}
                    </h3>
                  </div>
                  <div className="w-9 h-9 rounded-xl bg-indigo-50 flex items-center justify-center text-indigo-600 group-hover:scale-105 transition-transform shrink-0">
                    <Clock className="w-4 h-4" />
                  </div>
                </div>
                <div className="mt-3 pt-2.5 border-t border-indigo-50 flex items-center justify-between text-[11px]">
                  <span className="text-gray-400 truncate">Review</span>
                  <span className="inline-flex items-center text-indigo-600 font-bold shrink-0">
                    {totalPeriodCount > 0
                      ? Math.round((diverifikasiCount / totalPeriodCount) * 100)
                      : 0}
                    %
                  </span>
                </div>
              </div>

              {/* Card 4: Diproses */}
              <div className="bg-white rounded-2xl p-4 border border-amber-100 shadow-2xs hover:shadow-xs transition-shadow relative overflow-hidden group">
                <div className="flex items-start justify-between">
                  <div>
                    <p className="text-[11px] font-bold text-amber-600 uppercase tracking-wider">
                      Diproses
                    </p>
                    <h3 className="text-2xl sm:text-3xl font-extrabold text-amber-600 mt-1.5 tracking-tight">
                      {diprosesCount}
                    </h3>
                  </div>
                  <div className="w-9 h-9 rounded-xl bg-amber-50 flex items-center justify-center text-[#F59E0B] group-hover:scale-105 transition-transform shrink-0">
                    <Wrench className="w-4 h-4" />
                  </div>
                </div>
                <div className="mt-3 pt-2.5 border-t border-amber-50 flex items-center justify-between text-[11px]">
                  <span className="text-gray-400 truncate">Teknisi</span>
                  <span className="inline-flex items-center text-amber-600 font-bold shrink-0">
                    {totalPeriodCount > 0
                      ? Math.round((diprosesCount / totalPeriodCount) * 100)
                      : 0}
                    %
                  </span>
                </div>
              </div>
            </section>

            {/* ------------------------------------------------------------- */}
            {/* 4. FILTER, PERIODE, REFRESH & TABEL DAFTAR LAPORAN (TERPADU) */}
            {/* ------------------------------------------------------------- */}
            <section
              aria-label="Filter dan Daftar Tiket Laporan Masuk"
              className="bg-white rounded-2xl border border-gray-200/80 shadow-xs overflow-hidden"
            >
              {/* AREA FILTER, PERIODE & REFRESH */}
              <div className="bg-slate-50/75 p-4 sm:p-5 space-y-4">
                {/* Baris 1: Judul Daftar + Periode (Bulan/Tahun) + Tombol Segarkan */}
                <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
                  <div>
                    <h2 className="text-base sm:text-lg font-bold text-gray-900 leading-tight">
                      Daftar Laporan Aktif Civitas Kampus
                    </h2>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 sm:gap-2.5">
                    <span className="text-[11px] font-semibold text-gray-500 uppercase tracking-wider">
                      Periode:
                    </span>
                    <PeriodFilter
                      selectedDay={selectedDay}
                      selectedMonth={selectedMonth}
                      selectedYear={selectedYear}
                      onDayChange={(d) => {
                        setSelectedDay(d);
                        setCurrentPage(1);
                      }}
                      onMonthChange={(m) => {
                        setSelectedMonth(m);
                        if (selectedDay !== "Semua" && m !== "Semua") {
                          const y = selectedYear !== "Semua" ? Number(selectedYear) : 2024;
                          const maxDay = new Date(y, Number(m), 0).getDate();
                          if (Number(selectedDay) > maxDay) {
                            setSelectedDay("Semua");
                          }
                        }
                        setCurrentPage(1);
                      }}
                      onYearChange={(y) => {
                        setSelectedYear(y);
                        if (selectedDay !== "Semua" && selectedMonth !== "Semua") {
                          const yearNum = y !== "Semua" ? Number(y) : 2024;
                          const maxDay = new Date(yearNum, Number(selectedMonth), 0).getDate();
                          if (Number(selectedDay) > maxDay) {
                            setSelectedDay("Semua");
                          }
                        }
                        setCurrentPage(1);
                      }}
                    />
                    <button
                      type="button"
                      onClick={handleToggleTodayFilter}
                      aria-pressed={isTodayFilterActive}
                      title={
                        isTodayFilterActive
                          ? "Klik untuk menampilkan semua periode"
                          : "Tampilkan laporan yang masuk hari ini"
                      }
                      className={`inline-flex items-center gap-1.5 min-h-[38px] px-3 py-1.5 rounded-xl border text-xs font-semibold transition-colors cursor-pointer shadow-2xs ${
                        isTodayFilterActive
                          ? "bg-[#7A0C0C] border-[#7A0C0C] text-white hover:bg-[#650909]"
                          : "bg-white border-gray-200 text-gray-700 hover:bg-gray-100 hover:text-gray-900"
                      }`}
                    >
                      <Calendar className="w-3.5 h-3.5" />
                      <span>Hari Ini</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void fetchReports()}
                      disabled={loadingReports}
                      title="Perbarui data dari database"
                      className="inline-flex items-center gap-1.5 min-h-[38px] px-3 py-1.5 rounded-xl border border-gray-200 bg-white hover:bg-gray-100 text-xs font-semibold text-gray-700 hover:text-gray-900 transition-colors cursor-pointer disabled:opacity-50 shadow-2xs"
                    >
                      <RefreshCw
                        className={`w-3.5 h-3.5 ${
                          loadingReports ? "animate-spin" : ""
                        }`}
                      />
                      {/* <span className="hidden sm:inline">Segarkan</span> */}
                    </button>
                  </div>
                </div>

                {/* Baris 2: Input Pencarian & Dropdown Filter */}
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                  {/* Input Pencarian */}
                  <div className="relative flex-1">
                    <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-gray-400">
                      <Search className="w-4 h-4" />
                    </div>
                    <input
                      type="text"
                      value={searchTerm}
                      onChange={(e) => {
                        setSearchTerm(e.target.value);
                        setCurrentPage(1);
                      }}
                      placeholder="Cari ID laporan, nama pelapor, NIM/NIP, fasilitas, atau ruangan..."
                      className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-gray-200 bg-white text-sm text-gray-800 placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-[#7A0C0C] focus:border-[#7A0C0C] transition-all min-h-[44px]"
                    />
                    {searchTerm && (
                      <button
                        type="button"
                        onClick={() => setSearchTerm("")}
                        className="absolute inset-y-0 right-0 pr-3 flex items-center text-gray-400 hover:text-gray-600 cursor-pointer"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    )}
                  </div>

                  {/* Filter Dropdowns & Reset */}
                  <div className="flex flex-wrap sm:flex-nowrap items-center gap-2.5">
                    {/* Filter Lokasi Kampus (dihilangkan untuk admin masing-masing kampus) */}
                    {showLocationFilter && (
                      <div className="w-full sm:w-auto">
                        <select
                          value={filterLokasi}
                          onChange={(e) => {
                            setFilterLokasi(e.target.value);
                            setCurrentPage(1);
                          }}
                          aria-label="Filter berdasarkan lokasi kampus"
                          className="w-full sm:w-auto min-h-[44px] px-3.5 py-2 rounded-xl border border-gray-200 bg-white text-xs sm:text-sm font-medium text-gray-700 hover:border-gray-300 focus:outline-none focus:ring-2 focus:ring-[#7A0C0C] transition-colors cursor-pointer"
                        >
                          <option value="Semua">Semua Lokasi</option>
                          {LOKASI_KAMPUS_OPTIONS.map((kampus) => (
                            <option key={kampus} value={kampus}>
                              {kampus}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}

                    {/* Filter Kategori Laporan (khusus Wakil Rektor II) */}
                    {isWR2 && (
                      <div className="w-full sm:w-auto">
                        <select
                          value={filterKategori}
                          onChange={(e) => {
                            setFilterKategori(e.target.value);
                            setCurrentPage(1);
                          }}
                          aria-label="Filter berdasarkan kategori laporan"
                          className="w-full sm:w-auto min-h-[44px] px-3.5 py-2 rounded-xl border border-gray-200 bg-white text-xs sm:text-sm font-medium text-gray-700 hover:border-gray-300 focus:outline-none focus:ring-2 focus:ring-[#7A0C0C] transition-colors cursor-pointer"
                        >
                          <option value="Semua">Semua Kategori</option>
                          {KATEGORI_LAPORAN_OPTIONS.map((kategori) => (
                            <option key={kategori} value={kategori}>
                              {kategori}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}

                    {/* Filter Status Laporan Aktif */}
                    <div className="w-full sm:w-auto">
                      <select
                        value={filterStatus}
                        onChange={(e) => {
                          setFilterStatus(e.target.value);
                          setCurrentPage(1);
                        }}
                        aria-label="Filter berdasarkan status laporan aktif"
                        className="w-full sm:w-auto min-h-[44px] px-3.5 py-2 rounded-xl border border-gray-200 bg-white text-xs sm:text-sm font-medium text-gray-700 hover:border-gray-300 focus:outline-none focus:ring-2 focus:ring-[#7A0C0C] transition-colors cursor-pointer"
                      >
                        <option value="Semua">Semua Status Aktif</option>
                        <option value="Terkirim">Terkirim</option>
                        <option value="Diverifikasi">Diverifikasi</option>
                        <option value="Diproses">Diproses</option>
                      </select>
                    </div>

                    {/* Filter Status Baca (Semua / Sudah Dibaca / Belum Dibaca) */}
                    <div className="w-full sm:w-auto">
                      <select
                        value={filterBaca}
                        onChange={(e) => {
                          setFilterBaca(
                            e.target.value as "Semua" | "Sudah Dibaca" | "Belum Dibaca"
                          );
                          setCurrentPage(1);
                        }}
                        aria-label="Filter berdasarkan status baca laporan"
                        className="w-full sm:w-auto min-h-[44px] px-3.5 py-2 rounded-xl border border-gray-200 bg-white text-xs sm:text-sm font-medium text-gray-700 hover:border-gray-300 focus:outline-none focus:ring-2 focus:ring-[#7A0C0C] transition-colors cursor-pointer"
                      >
                        <option value="Semua">Semua Laporan</option>
                        <option value="Belum Dibaca">Belum Dibaca</option>
                        <option value="Sudah Dibaca">Sudah Dibaca</option>
                      </select>
                    </div>

                    {/* Tombol Reset Filter */}
                    <button
                      type="button"
                      onClick={handleResetFilter}
                      className="text-xs sm:text-sm font-semibold text-slate-500 hover:text-slate-900 px-3 py-2 transition-colors cursor-pointer"
                      title="Reset seluruh filter"
                    >
                      Reset
                    </button>
                  </div>
                </div>

                {/* Status Aktif Filter Info */}
                {(debouncedSearchTerm !== "" ||
                  selectedDay !== "Semua" ||
                  selectedMonth !== "Semua" ||
                  selectedYear !== "Semua" ||
                  (showLocationFilter && filterLokasi !== "Semua") ||
                  (isWR2 && filterKategori !== "Semua") ||
                  filterStatus !== "Semua" ||
                  filterBaca !== "Semua") && (
                  <div className="pt-2.5 border-t border-gray-200/70 flex flex-wrap items-center gap-2 text-xs text-gray-500">
                    <span className="font-medium text-gray-700">Filter aktif:</span>
                    {(selectedDay !== "Semua" ||
                      selectedMonth !== "Semua" ||
                      selectedYear !== "Semua") && (
                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-white border border-gray-200 text-gray-800">
                        Periode: {periodLabel}
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedDay("Semua");
                            setSelectedMonth("Semua");
                            setSelectedYear("Semua");
                          }}
                          className="hover:text-red-600 cursor-pointer"
                        >
                          ×
                        </button>
                      </span>
                    )}
                    {debouncedSearchTerm && (
                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-white border border-gray-200 text-gray-800">
                        Pencarian: &quot;{debouncedSearchTerm}&quot;
                        <button
                          type="button"
                          onClick={() => setSearchTerm("")}
                          className="hover:text-red-600 cursor-pointer"
                        >
                          ×
                        </button>
                      </span>
                    )}
                    {showLocationFilter && filterLokasi !== "Semua" && (
                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-white border border-gray-200 text-gray-800">
                        {filterLokasi}
                        <button
                          type="button"
                          onClick={() => setFilterLokasi("Semua")}
                          className="hover:text-red-600 cursor-pointer"
                        >
                          ×
                        </button>
                      </span>
                    )}
                    {isWR2 && filterKategori !== "Semua" && (
                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-white border border-gray-200 text-gray-800">
                        Kategori: {filterKategori}
                        <button
                          type="button"
                          onClick={() => setFilterKategori("Semua")}
                          className="hover:text-red-600 cursor-pointer"
                        >
                          ×
                        </button>
                      </span>
                    )}
                    {filterStatus !== "Semua" && (
                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-white border border-gray-200 text-gray-800">
                        Status: {filterStatus}
                        <button
                          type="button"
                          onClick={() => setFilterStatus("Semua")}
                          className="hover:text-red-600 cursor-pointer"
                        >
                          ×
                        </button>
                      </span>
                    )}
                    {filterBaca !== "Semua" && (
                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-white border border-gray-200 text-gray-800">
                        Tampilan: {filterBaca}
                        <button
                          type="button"
                          onClick={() => setFilterBaca("Semua")}
                          className="hover:text-red-600 cursor-pointer"
                        >
                          ×
                        </button>
                      </span>
                    )}
                    <span className="text-gray-400">
                      (Ditemukan {filteredReports.length} laporan)
                    </span>
                  </div>
                )}
              </div>

              {/* VISUAL PEMBATAS ANTARA AREA FILTER DAN TABEL DAFTAR LAPORAN */}
              <div className="h-[3px] w-full bg-[#7A0C0C]" />
              <div className="px-4 sm:px-5 py-3 bg-white border-b border-gray-200/80 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="w-2 h-2 rounded-full bg-[#7A0C0C]" />
                  <span className="text-xs font-bold uppercase tracking-wider text-gray-700">
                    Tabel Daftar Laporan Aktif
                  </span>
                  <span className="text-xs text-gray-400">• {periodLabel}</span>
                  {unreadTerkirimCount > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setFilterBaca((prev) =>
                          prev === "Belum Dibaca" ? "Semua" : "Belum Dibaca"
                        );
                        setCurrentPage(1);
                      }}
                      title={
                        filterBaca === "Belum Dibaca"
                          ? "Tampilkan semua laporan"
                          : "Filter hanya laporan belum dibaca"
                      }
                      className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-blue-50 hover:bg-blue-100 text-[#3B82F6] border border-blue-200/70 transition-colors cursor-pointer"
                    >
                      <span className="relative flex h-1.5 w-1.5">
                        <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-blue-400 opacity-75" />
                        <span className="relative inline-flex rounded-full h-1.5 w-1.5 bg-[#3B82F6]" />
                      </span>
                      {unreadTerkirimCount} belum dibuka
                    </button>
                  )}
                </div>
                <div className="text-xs text-gray-500 font-medium">
                  {loadingReports ? (
                    <span>Memuat data laporan...</span>
                  ) : (
                    <>
                      Menampilkan{" "}
                      <span className="font-bold text-gray-800">
                        {filteredReports.length > 0 ? startIndex + 1 : 0}
                      </span>{" "}
                      -{" "}
                      <span className="font-bold text-gray-800">
                        {Math.min(startIndex + itemsPerPage, filteredReports.length)}
                      </span>{" "}
                      dari{" "}
                      <span className="font-bold text-gray-800">
                        {filteredReports.length}
                      </span>{" "}
                      laporan
                    </>
                  )}
                </div>
              </div>

              {/* KONTEN LOADING SKELETON */}
              {loadingReports ? (
                <>
                  {/* Skeleton Desktop Table */}
                  <div className="hidden md:block overflow-x-auto">
                    <table className="w-full text-left text-sm">
                      <thead className="bg-gray-50/75 border-b border-gray-200/80 text-[11px] font-bold text-gray-500 uppercase tracking-wider">
                        <tr>
                          {tableColumns.map((col) => (
                            <th
                              key={col.label}
                              scope="col"
                              className={`px-5 py-3.5 ${col.alignRight ? "text-right" : ""}`}
                            >
                              {col.label}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-gray-100">
                        {Array.from({ length: 5 }).map((_, idx) => (
                          <tr key={idx} className="animate-pulse">
                            <td className="px-5 py-4 align-top">
                              <div className="h-4 bg-gray-200 rounded w-10" />
                            </td>
                            <td className="px-5 py-4 align-top">
                              <div className="h-6 bg-gray-200 rounded-xl w-24 mb-1.5" />
                              <div className="h-1.5 bg-gray-100 rounded-full w-24" />
                            </td>
                            <td className="px-5 py-4 align-top">
                              <div className="h-4 bg-gray-100 rounded w-32" />
                            </td>
                            <td className="px-5 py-4 align-top">
                              <div className="h-4 bg-gray-200 rounded w-28 mb-1.5" />
                              <div className="h-3 bg-gray-100 rounded w-20 mb-1" />
                              <div className="h-3 bg-gray-100 rounded w-16" />
                            </td>
                            {isWR2 && (
                              <td className="px-5 py-4 align-top">
                                <div className="h-4 bg-gray-200 rounded w-20" />
                              </td>
                            )}
                            <td className="px-5 py-4 align-top">
                              <div className="h-4 bg-gray-200 rounded w-36 mb-1.5" />
                              <div className="h-3 bg-gray-100 rounded w-44 mb-1" />
                              <div className="h-3 bg-gray-100 rounded w-24" />
                            </td>
                            <td className="px-5 py-4 align-top">
                              <div className="h-6 bg-gray-200 rounded-full w-20" />
                            </td>
                            <td className="px-5 py-4 align-top text-right">
                              <div className="h-7 bg-gray-200 rounded-xl w-16 ml-auto" />
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  {/* Skeleton Mobile Cards */}
                  <div className="md:hidden divide-y divide-gray-100">
                    {Array.from({ length: 3 }).map((_, idx) => (
                      <div key={idx} className="p-4 space-y-3 animate-pulse">
                        <div className="flex items-start justify-between">
                          <div className="h-4 bg-gray-200 rounded w-24" />
                          <div className="h-5 bg-gray-200 rounded-full w-16" />
                        </div>
                        <div className="h-4 bg-gray-200 rounded w-40" />
                        <div className="h-12 bg-gray-100 rounded-xl" />
                        <div className="h-4 bg-gray-200 rounded w-28" />
                      </div>
                    ))}
                  </div>
                </>
              ) : filteredReports.length === 0 ? (
                /* KONTEN JIKA KOSONG */
                <div className="py-12 px-4 text-center space-y-3">
                  <div className="w-12 h-12 rounded-full bg-gray-100 text-gray-400 mx-auto flex items-center justify-center">
                    <AlertCircle className="w-6 h-6" />
                  </div>
                  <h3 className="text-sm sm:text-base font-bold text-gray-800">
                    {activeReports.length === 0
                      ? "Tidak ada laporan aktif saat ini"
                      : "Tidak ada laporan aktif yang sesuai kriteria"}
                  </h3>
                  <p className="text-xs text-gray-500 max-w-sm mx-auto">
                    {activeReports.length === 0
                      ? "Seluruh laporan yang masuk sudah selesai ditangani atau ditolak dan tersimpan di halaman Riwayat Laporan."
                      : "Silakan ubah kata kunci pencarian atau reset filter untuk melihat laporan aktif lainnya."}
                  </p>
                  {activeReports.length > 0 && (
                    <button
                      type="button"
                      onClick={handleResetFilter}
                      className="mt-2 px-4 py-2 rounded-xl text-xs font-semibold text-[#7A0C0C] bg-[#7A0C0C]/10 hover:bg-[#7A0C0C]/20 transition-colors cursor-pointer"
                    >
                      Reset Semua Filter
                    </button>
                  )}
                </div>
              ) : (
                <>
                  {/* --- TAMPILAN DESKTOP & TABLET: TABEL RESIK DENGAN HOVER EFFECT --- */}
                  <div className="hidden md:block overflow-x-auto">
                    <table className="w-full text-left text-sm">
                      <thead className="bg-gray-50/75 border-b border-gray-200/80 text-[11px] font-bold text-gray-500 uppercase tracking-wider">
                        <tr>
                          {tableColumns.map((col) => (
                            <th
                              key={col.label}
                              scope="col"
                              className={`px-5 py-3.5 ${col.alignRight ? "text-right" : ""}`}
                            >
                              {col.label}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-gray-100">
                        {currentReports.map((report) => {
                          const isUnread =
                            report.status === "Terkirim" &&
                            !seenReportIds.has(report.idRaw);
                          const isTopPriority =
                            report.isGroupEscalated ||
                            report.priorityLevel === "kritis" ||
                            report.severityLevel === "berat";

                          return (
                          <tr
                            key={report.id}
                            className={`transition-colors group ${
                              isUnread
                                ? "bg-blue-50/35 hover:bg-blue-50/65"
                                : isTopPriority
                                  ? "bg-red-50/30 hover:bg-red-50/65"
                                  : "hover:bg-gray-50/80"
                            }`}
                          >
                            {/* Kolom ID */}
                            <td
                              className={`px-5 py-4 align-top whitespace-nowrap ${
                                isUnread
                                  ? "border-l-[3px] border-l-[#3B82F6] pl-[17px]"
                                  : isTopPriority
                                    ? "border-l-[3px] border-l-red-500 pl-[17px]"
                                    : ""
                              }`}
                            >
                              <div className="flex items-center gap-2">
                                {isUnread && (
                                  <span
                                    title="Laporan baru belum dibuka"
                                    className="relative flex h-2 w-2 shrink-0"
                                  >
                                    <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-blue-400 opacity-75" />
                                    <span className="relative inline-flex rounded-full h-2 w-2 bg-[#3B82F6]" />
                                  </span>
                                )}
                                <span className="font-mono font-bold text-xs text-[#7A0C0C] block group-hover:underline">
                                  {report.id}
                                </span>
                              </div>
                              {isUnread && (
                                <span className="inline-block mt-1 text-[10px] font-semibold text-[#3B82F6] bg-blue-100/70 px-1.5 py-0.5 rounded-md">
                                  Baru
                                </span>
                              )}
                            </td>

                            {/* Kolom Prioritas */}
                            <td className="px-5 py-4 align-top whitespace-nowrap">
                              <div className="space-y-1">
                                <PriorityScoreBadge
                                  score={report.priorityScore}
                                  level={report.priorityLevel}
                                />
                                {report.isGroupEscalated && (
                                  <span className="inline-flex items-center px-1.5 py-0.5 rounded-md text-[10px] font-bold bg-[#7A0C0C] text-white">
                                    Eskalasi ({report.groupUniqueReporters} Pelapor)
                                  </span>
                                )}
                              </div>
                            </td>

                            {/* Kolom Tanggal */}
                            <td className="px-5 py-4 align-top whitespace-nowrap">
                              <span className="text-xs text-gray-500 flex items-center gap-1.5">
                                <Calendar className="w-3.5 h-3.5 text-gray-400 shrink-0" />
                                {report.tanggal} • {report.waktu}
                              </span>
                            </td>

                            {/* Kolom Pelapor */}
                            <td className="px-5 py-4 align-top">
                              <div className="font-semibold text-gray-900 leading-snug">
                                {report.pelaporNama}
                              </div>
                              <div className="text-xs text-gray-500 mt-0.5">
                                {getReporterIdentityLabel(report.pelaporNim)}: {report.pelaporNim}
                              </div>
                              <span className="inline-block mt-1 text-[10px] font-medium px-2 py-0.5 rounded bg-gray-100 text-gray-600">
                                {report.pelaporRole}
                              </span>
                              {report.groupMemberCount > 1 && (
                                <span className="block mt-1 text-[11px] font-semibold text-[#7A0C0C]">
                                  +{report.groupMemberCount - 1} laporan serupa
                                </span>
                              )}
                            </td>

                            {/* Kolom Kategori Laporan (Khusus WR 2) */}
                            {isWR2 && (
                              <td className="px-5 py-4 align-top whitespace-nowrap">
                                <span
                                  className={`text-xs font-semibold ${getKategoriTextColorClass(
                                    report.kategori
                                  )}`}
                                >
                                  {normalizeKategoriLaporan(report.kategori)}
                                </span>
                              </td>
                            )}

                            {/* Kolom Lokasi & Fasilitas */}
                            <td className="px-5 py-4 align-top max-w-xs">
                              <div className="font-semibold text-gray-900">
                                <span>{report.fasilitas}</span>
                              </div>
                              <div className="text-xs text-gray-600 flex items-start gap-1 mt-1 leading-relaxed">
                                <MapPin className="w-3.5 h-3.5 text-[#7A0C0C] shrink-0 mt-0.5" />
                                <span>{report.lokasi}</span>
                              </div>
                              <span className="text-[11px] font-medium text-gray-500 mt-1 block">
                                {report.kampus}
                              </span>
                              {report.groupMemberCount > 1 && (
                                <div className="flex flex-wrap items-center gap-1.5 mt-2">
                                  <span
                                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                                      report.isGroupEscalated
                                        ? "bg-red-50 text-red-700 border-red-200"
                                        : "bg-amber-50 text-amber-800 border-amber-200"
                                    }`}
                                    title={
                                      report.isGroupEscalated
                                        ? `Eskalasi otomatis (${report.groupUniqueReporters} pelapor berbeda)`
                                        : `${report.groupMemberCount} laporan serupa tergabung (${report.groupUniqueReporters} pelapor berbeda)`
                                    }
                                  >
                                    <Layers className="w-3 h-3 shrink-0" />
                                    <span>{report.groupMemberCount} Laporan Serupa</span>
                                  </span>
                                </div>
                              )}
                            </td>

                            {/* Kolom Status */}
                            <td className="px-5 py-4 align-top">
                              {getStatusBadge(report.status)}
                            </td>

                            {/* Kolom Aksi */}
                            <td className="px-5 py-4 align-top text-right">
                              <button
                                type="button"
                                onClick={() => handleOpenDetailModal(report)}
                                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-semibold text-[#7A0C0C] bg-[#7A0C0C]/10 hover:bg-[#7A0C0C] hover:text-white transition-all shadow-2xs active:scale-95 cursor-pointer"
                              >
                                <span>Detail</span>
                                <ExternalLink className="w-3 h-3" />
                              </button>
                            </td>
                          </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>

                  {/* --- TAMPILAN MOBILE: LIST OF CARDS ADAPTIF (320px - 768px) --- */}
                  <div className="md:hidden divide-y divide-gray-100">
                    {currentReports.map((report) => {
                      const isUnread =
                        report.status === "Terkirim" &&
                        !seenReportIds.has(report.idRaw);
                      const isTopPriority =
                        report.isGroupEscalated ||
                        report.priorityLevel === "kritis" ||
                        report.severityLevel === "berat";

                      return (
                      <div
                        key={report.id}
                        className={`p-4 space-y-3 transition-colors ${
                          isUnread
                            ? "bg-blue-50/35 hover:bg-blue-50/60 border-l-[3px] border-l-[#3B82F6]"
                            : isTopPriority
                              ? "bg-red-50/30 hover:bg-red-50/60 border-l-[3px] border-l-red-500"
                              : "hover:bg-gray-50/70"
                        }`}
                      >
                        {/* Header Card: Tiket, Prioritas & Status */}
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <div className="flex flex-wrap items-center gap-1.5">
                              {isUnread && (
                                <span
                                  title="Laporan baru belum dibuka"
                                  className="relative flex h-2 w-2 shrink-0"
                                >
                                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-blue-400 opacity-75" />
                                  <span className="relative inline-flex rounded-full h-2 w-2 bg-[#3B82F6]" />
                                </span>
                              )}
                              <span className="font-mono text-xs font-bold text-[#7A0C0C]">
                                {report.id}
                              </span>
                              <PriorityScoreBadge
                                score={report.priorityScore}
                                level={report.priorityLevel}
                                size="sm"
                              />
                              {isUnread && (
                                <span className="text-[10px] font-semibold text-[#3B82F6] bg-blue-100/70 px-1.5 py-0.5 rounded-md">
                                  Baru
                                </span>
                              )}
                            </div>
                            <p className="text-[11px] text-gray-500 flex items-center gap-1 mt-0.5">
                              <Calendar className="w-3 h-3 text-gray-400" />
                              {report.tanggal} • {report.waktu}
                            </p>
                          </div>
                          <div className="flex flex-col items-end gap-1">
                            {getStatusBadge(report.status)}
                            {isWR2 && (
                              <span
                                className={`text-[11px] font-semibold ${getKategoriTextColorClass(
                                  report.kategori
                                )}`}
                              >
                                {normalizeKategoriLaporan(report.kategori)}
                              </span>
                            )}
                          </div>
                        </div>

                        {report.groupMemberCount > 1 && (
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span
                              className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${
                                report.isGroupEscalated
                                  ? "bg-red-50 text-red-700 border-red-200"
                                  : "bg-amber-50 text-amber-800 border-amber-200"
                              }`}
                            >
                              <Layers className="w-3 h-3 shrink-0" />
                              <span>{report.groupMemberCount} Laporan Serupa</span>
                            </span>
                            {report.isGroupEscalated && (
                              <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-bold bg-[#7A0C0C] text-white">
                                Eskalasi ({report.groupUniqueReporters} Pelapor)
                              </span>
                            )}
                          </div>
                        )}

                        {/* Informasi Fasilitas & Kerusakan */}
                        <div>
                          <h3 className="text-sm font-bold text-gray-900">
                            {report.fasilitas}
                          </h3>
                          <p className="text-xs text-gray-600 line-clamp-2 mt-1 leading-relaxed">
                            {report.deskripsi}
                          </p>
                        </div>

                        {/* Lokasi Kejadian */}
                        <div className="text-xs text-gray-600 flex items-start gap-1.5 bg-gray-50 p-2.5 rounded-xl">
                          <MapPin className="w-4 h-4 text-[#7A0C0C] shrink-0 mt-0.5" />
                          <div>
                            <p className="font-medium text-gray-800">
                              {report.lokasi}
                            </p>
                            <p className="text-[11px] text-gray-500">
                              {report.kampus}
                            </p>
                          </div>
                        </div>

                        {/* Footer Card: Pelapor & Tombol Detail (Touch Target 44px) */}
                        <div className="pt-2 border-t border-gray-100 flex items-center justify-between gap-2">
                          <div className="text-xs min-w-0">
                            <span className="text-gray-500">Pelapor: </span>
                            <span className="font-semibold text-gray-800 block truncate">
                              {report.pelaporNama}
                            </span>
                            <span className="text-[11px] text-gray-500 block font-mono">
                              {getReporterIdentityLabel(report.pelaporNim)}: {report.pelaporNim}
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleOpenDetailModal(report)}
                            className="min-h-[44px] min-w-[88px] inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold text-white bg-[#7A0C0C] hover:bg-[#6e1010] active:scale-98 transition-colors shadow-xs cursor-pointer"
                          >
                            <span>Detail</span>
                            <ExternalLink className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                      );
                    })}
                  </div>
                </>
              )}

              {/* ------------------------------------------------------------- */}
              {/* 6. PAGINATION INTERAKTIF */}
              {/* ------------------------------------------------------------- */}
              <div className="p-4 sm:p-5 border-t border-gray-100 bg-gray-50/50 flex flex-col sm:flex-row items-center justify-between gap-3">
                <div className="text-xs text-gray-500 text-center sm:text-left">
                  Halaman{" "}
                  <span className="font-bold text-gray-800">
                    {filteredReports.length > 0 ? safeCurrentPage : 0}
                  </span>{" "}
                  dari{" "}
                  <span className="font-bold text-gray-800">{totalPages}</span>
                </div>

                <div className="flex items-center gap-1.5">
                  {/* Tombol Sebelumnya */}
                  <button
                    type="button"
                    onClick={() => setCurrentPage((prev) => Math.max(Math.min(prev, totalPages) - 1, 1))}
                    disabled={safeCurrentPage === 1 || loadingReports}
                    className="min-h-[44px] min-w-[44px] flex items-center justify-center px-3 py-2 rounded-xl border border-gray-200 bg-white text-xs font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer"
                    aria-label="Halaman sebelumnya"
                  >
                    <ChevronLeft className="w-4 h-4 mr-1" />
                    <span className="hidden sm:inline">Sebelumnya</span>
                  </button>

                  {/* Angka Pagination */}
                  <div className="flex items-center gap-1">
                    {Array.from({ length: totalPages }, (_, i) => i + 1).map(
                      (pageNum) => (
                        <button
                          key={pageNum}
                          type="button"
                          onClick={() => setCurrentPage(pageNum)}
                          disabled={loadingReports}
                          className={`min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-xs font-bold transition-all cursor-pointer ${
                            safeCurrentPage === pageNum
                              ? "bg-[#7A0C0C] text-white shadow-xs"
                              : "bg-white border border-gray-200 text-gray-700 hover:bg-gray-100"
                          }`}
                        >
                          {pageNum}
                        </button>
                      )
                    )}
                  </div>

                  {/* Tombol Selanjutnya */}
                  <button
                    type="button"
                    onClick={() =>
                      setCurrentPage((prev) => Math.min(Math.min(prev, totalPages) + 1, totalPages))
                    }
                    disabled={
                      safeCurrentPage === totalPages ||
                      totalPages === 0 ||
                      loadingReports
                    }
                    className="min-h-[44px] min-w-[44px] flex items-center justify-center px-3 py-2 rounded-xl border border-gray-200 bg-white text-xs font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer"
                    aria-label="Halaman selanjutnya"
                  >
                    <span className="hidden sm:inline">Selanjutnya</span>
                    <ChevronRight className="w-4 h-4 ml-1" />
                  </button>
                </div>
              </div>
            </section>
          </main>

          {/* ------------------------------------------------------------- */}
          {/* 7. MODAL DETAIL LAPORAN (MENDUKUNG DETAIL ANGGOTA GRUP) */}
          {/* ------------------------------------------------------------- */}
          {selectedReport && (
            <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-in fade-in duration-200">
              <div className="relative w-full max-w-2xl bg-white rounded-3xl shadow-2xl border border-gray-100 overflow-hidden max-h-[90vh] flex flex-col">
                {/* Header Modal */}
                <div className="p-5 border-b border-gray-100 bg-gray-50/50 flex items-center justify-between shrink-0 gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-10 h-10 rounded-xl bg-[#7A0C0C]/10 text-[#7A0C0C] flex items-center justify-center font-bold shrink-0">
                      {selectedReport.groupMemberCount > 1 ? (
                        <Layers className="w-5 h-5" />
                      ) : (
                        <Inbox className="w-5 h-5" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-base font-bold text-gray-900">
                          {selectedReport.groupMemberCount > 1
                            ? "Detail Grup Laporan Serupa"
                            : "Rincian Tiket Laporan"}
                        </h3>
                        <span className="font-mono text-xs font-bold text-[#7A0C0C]">
                          #{selectedReport.id}
                        </span>
                        {selectedReport.groupMemberCount > 1 && (
                          <span
                            className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${
                              selectedReport.isGroupEscalated
                                ? "bg-red-50 text-red-700 border-red-200"
                                : "bg-amber-50 text-amber-800 border-amber-200"
                            }`}
                          >
                            <Layers className="w-3 h-3 shrink-0" />
                            <span>{selectedReport.groupMemberCount} Laporan Serupa</span>
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-gray-500">
                        Masuk pada {selectedReport.tanggal} pukul{" "}
                        {selectedReport.waktu} WIB
                      </p>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={handleCloseDetailModal}
                    disabled={transferLoading}
                    aria-label="Tutup modal"
                    className="w-10 h-10 rounded-full bg-gray-100 hover:bg-gray-200 text-gray-600 flex items-center justify-center transition-colors cursor-pointer disabled:opacity-50 shrink-0"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>

                {/* Tab Switcher untuk Tiket Tergabung dalam Grup */}
                {selectedReport.groupMemberCount > 1 && (
                  <div className="px-5 sm:px-6 pt-2.5 bg-slate-50/75 border-b border-slate-200/80 flex flex-wrap items-center justify-between gap-2 shrink-0">
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => setDetailTab("utama")}
                        className={`px-3.5 py-2 text-xs font-bold border-b-2 transition-colors cursor-pointer ${
                          detailTab === "utama"
                            ? "border-[#7A0C0C] text-[#7A0C0C]"
                            : "border-transparent text-slate-500 hover:text-slate-800"
                        }`}
                      >
                        Tiket Utama
                      </button>
                      <button
                        type="button"
                        onClick={() => setDetailTab("grup")}
                        className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold border-b-2 transition-colors cursor-pointer ${
                          detailTab === "grup"
                            ? "border-[#7A0C0C] text-[#7A0C0C]"
                            : "border-transparent text-slate-500 hover:text-slate-800"
                        }`}
                      >
                        <Users className="w-3.5 h-3.5" />
                        <span>
                          Anggota Grup (
                          {selectedReport.groupMembers.length || selectedReport.groupMemberCount})
                        </span>
                      </button>
                    </div>
                    <div className="pb-2 flex items-center gap-2 text-[11px] font-semibold">
                      <span className="text-slate-600">
                        {selectedReport.groupUniqueReporters} pelapor berbeda
                      </span>
                      {selectedReport.isGroupEscalated && (
                        <span className="px-2 py-0.5 rounded-md bg-red-600 text-white text-[10px] font-bold">
                          Eskalasi Otomatis
                        </span>
                      )}
                    </div>
                  </div>
                )}

                {/* Konten Modal Scrollable */}
                <div className="p-5 sm:p-6 space-y-5 overflow-y-auto flex-1 text-sm">
                  {/* Banner Eskalasi Otomatis untuk Grup (>= 3 pelapor berbeda) */}
                  {selectedReport.groupMemberCount > 1 && selectedReport.isGroupEscalated && (
                    <div className="px-4 py-3 bg-red-50/85 border border-red-200 rounded-2xl flex items-start gap-2.5 text-xs text-red-900">
                      <ShieldAlert className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                      <div className="space-y-0.5">
                        <p className="font-bold">
                          Prioritas Dieskalasi Otomatis ke Tingkat Kritis (Skor {selectedReport.priorityScore})
                        </p>
                        <p className="text-red-800/90 leading-relaxed">
                          Tercatat <strong>{selectedReport.groupUniqueReporters} pelapor berbeda</strong>{" "}
                          ({selectedReport.groupMemberCount} laporan serupa) melaporkan masalah fisik yang sama.
                          Perubahan status pada tiket utama otomatis disinkronkan ke seluruh anggota grup.
                        </p>
                      </div>
                    </div>
                  )}

                  {detailTab === "grup" && selectedReport.groupMemberCount > 1 ? (
                    /* Daftar Seluruh Anggota Grup */
                    <div className="space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
                        <div>
                          <p className="font-semibold text-slate-800">
                            Seluruh laporan serupa yang digabungkan ke tiket ini:
                          </p>
                          <p className="text-[11px] text-slate-500 mt-0.5">
                            Klik salah satu laporan untuk langsung membuka halaman detail berdasarkan ID laporan tersebut.
                          </p>
                        </div>
                        {selectedReport.similarityConfidence != null && (
                          <span className="text-[11px] text-slate-500">
                            Keyakinan verifikasi AI:{" "}
                            <strong className="text-slate-700">
                              {Math.round(selectedReport.similarityConfidence * 100)}%
                            </strong>
                          </span>
                        )}
                      </div>

                      {loadingDetailId === selectedReport.idRaw &&
                      selectedReport.groupMembers.length === 0 ? (
                        <div className="py-10 flex flex-col items-center justify-center gap-2 text-xs text-slate-500">
                          <Loader2 className="w-5 h-5 animate-spin text-[#7A0C0C]" />
                          <span>Memuat daftar anggota grup...</span>
                        </div>
                      ) : selectedReport.groupMembers.length === 0 ? (
                        <div className="p-4 rounded-2xl border border-slate-200 bg-slate-50 text-xs text-slate-500">
                          Data anggota grup tidak tersedia.
                        </div>
                      ) : (
                        <div className="divide-y divide-slate-200 border border-slate-200 rounded-2xl bg-white overflow-hidden">
                          {selectedReport.groupMembers.map((member, memberIdx) => {
                            const memberPhotos = getFotoList(member.foto)
                              .map(getFotoUrl)
                              .filter((url) => url.length > 0);
                            const memberCode = formatReportId(member.id_laporan);

                            return (
                              <div
                                key={member.id_laporan}
                                role="button"
                                tabIndex={0}
                                onClick={() => handleNavigateToMemberDetail(member.id_laporan)}
                                onKeyDown={(e) => {
                                  if (e.key === "Enter" || e.key === " ") {
                                    e.preventDefault();
                                    handleNavigateToMemberDetail(member.id_laporan);
                                  }
                                }}
                                title={`Buka halaman detail laporan #${memberCode}`}
                                className="group/member p-4 space-y-2.5 cursor-pointer transition-colors hover:bg-slate-50/90 active:bg-slate-100/70 focus:outline-none focus-visible:bg-slate-50 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#7A0C0C]"
                              >
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <div className="flex flex-wrap items-center gap-2">
                                    <span className="font-mono text-xs font-bold text-[#7A0C0C] group-hover/member:underline">
                                      #{memberCode}
                                    </span>
                                    {member.is_primary && (
                                      <span className="px-2 py-0.5 rounded-md bg-[#7A0C0C]/10 text-[#7A0C0C] text-[10px] font-bold">
                                        Tiket Utama
                                      </span>
                                    )}
                                    <span className="text-xs font-bold text-slate-900">
                                      {member.nama_pelapor}
                                    </span>
                                    {member.nim && (
                                      <span className="text-[11px] font-mono text-slate-500">
                                        ({getReporterIdentityLabel(member.nim)}: {member.nim})
                                      </span>
                                    )}
                                  </div>
                                  <div className="flex items-center gap-2 text-[11px] text-slate-500">
                                    <span>{formatDateTimeId(member.tanggal_buat)}</span>
                                    {member.status_terkini && (
                                      <AdminStatusBadge status={member.status_terkini} />
                                    )}
                                  </div>
                                </div>

                                {member.lokasi && (
                                  <div className="flex items-start gap-1.5 text-xs text-slate-600">
                                    <MapPin className="w-3.5 h-3.5 text-[#7A0C0C] shrink-0 mt-0.5" />
                                    <span className="font-medium">{member.lokasi}</span>
                                  </div>
                                )}

                                <p className="text-xs sm:text-sm text-slate-700 leading-relaxed whitespace-pre-wrap">
                                  {member.deskripsi || "-"}
                                </p>

                                {member.similarity_reason && !member.is_primary && (
                                  <p className="text-[11px] text-slate-500 italic">
                                    Catatan pencocokan AI: {member.similarity_reason}
                                  </p>
                                )}

                                <div className="flex flex-wrap items-end justify-between gap-3 pt-1">
                                  <div className="min-w-0">
                                    {memberPhotos.length > 0 ? (
                                      <div className="flex flex-wrap items-center gap-2">
                                        {memberPhotos.map((photoUrl, photoIdx) => (
                                          <button
                                            key={`${member.id_laporan}-${photoIdx}`}
                                            type="button"
                                            onClick={(e) => {
                                              e.stopPropagation();
                                              setPreviewGallery({
                                                images: memberPhotos,
                                                index: photoIdx,
                                                titlePrefix: `Foto Bukti #${memberCode}`,
                                              });
                                            }}
                                            onKeyDown={(e) => e.stopPropagation()}
                                            className="group relative w-24 h-20 rounded-xl overflow-hidden border border-slate-200 bg-slate-100 cursor-pointer focus:outline-none focus:ring-2 focus:ring-[#7A0C0C]"
                                            title="Klik untuk melihat ukuran penuh"
                                          >
                                            {/* eslint-disable-next-line @next/next/no-img-element */}
                                            <img
                                              src={getThumbnailFotoUrl(photoUrl, 300)}
                                              alt={`Foto pelapor ${memberIdx + 1} #${photoIdx + 1}`}
                                              loading="lazy"
                                              decoding="async"
                                              className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-200"
                                            />
                                            <span className="absolute inset-0 bg-black/25 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                                              <Eye className="w-4 h-4 text-white" />
                                            </span>
                                          </button>
                                        ))}
                                      </div>
                                    ) : loadingDetailId === selectedReport.idRaw ? (
                                      <p className="text-[11px] text-slate-400 flex items-center gap-1.5">
                                        <Loader2 className="w-3 h-3 animate-spin" />
                                        <span>Memuat lampiran foto anggota...</span>
                                      </p>
                                    ) : (
                                      <p className="text-[11px] text-slate-400">
                                        Tidak ada lampiran foto pada laporan ini.
                                      </p>
                                    )}
                                  </div>

                                  <span className="inline-flex items-center gap-1 text-[11px] font-bold text-[#7A0C0C] group-hover/member:underline shrink-0">
                                    <span>Lihat Detail #{memberCode}</span>
                                    <ExternalLink className="w-3.5 h-3.5" />
                                  </span>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  ) : (
                    <>
                      {/* Status & Prioritas Banner */}
                      <div className="p-3.5 rounded-2xl bg-gray-50 border border-gray-200/60 flex flex-wrap items-center justify-between gap-3">
                        <div className="flex flex-wrap items-center gap-3">
                          <div className="flex items-center gap-2">
                            <span className="text-xs text-gray-500 font-medium">
                              Status:
                            </span>
                            {getStatusBadge(selectedReport.status)}
                          </div>
                          <div className="flex items-center gap-2">
                            <span className="text-xs text-gray-500 font-medium">
                              Prioritas:
                            </span>
                            <PriorityScoreBadge
                              score={selectedReport.priorityScore}
                              level={selectedReport.priorityLevel}
                              size="sm"
                            />
                          </div>
                        </div>

                        {selectedReport.groupMemberCount > 1 && (
                          <button
                            type="button"
                            onClick={() => setDetailTab("grup")}
                            className="inline-flex items-center gap-1 text-xs font-bold text-[#7A0C0C] hover:underline cursor-pointer"
                          >
                            <Users className="w-3.5 h-3.5" />
                            <span>
                              Lihat {selectedReport.groupMemberCount} laporan serupa →
                            </span>
                          </button>
                        )}
                      </div>

                      {/* Rincian Pelapor */}
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 p-4 rounded-2xl border border-gray-100 bg-white">
                        <div>
                          <span className="text-xs text-gray-400 block font-medium">
                            {selectedReport.groupMemberCount > 1
                              ? "Nama Pelapor Pertama"
                              : "Nama Pelapor"}
                          </span>
                          <span className="font-semibold text-gray-900">
                            {selectedReport.pelaporNama}
                          </span>
                        </div>
                        <div>
                          <span className="text-xs text-gray-400 block font-medium">
                            {getReporterIdentityLabel(selectedReport.pelaporNim)}
                          </span>
                          <span className="font-semibold text-gray-900">
                            {selectedReport.pelaporNim} ({selectedReport.pelaporRole})
                          </span>
                        </div>
                        <div>
                          <span className="text-xs text-gray-400 block font-medium">
                            Kategori Laporan
                          </span>
                          <span className="font-semibold text-gray-900">
                            {selectedReport.kategori}
                          </span>
                        </div>
                        <div>
                          <span className="text-xs text-gray-400 block font-medium">
                            Lokasi
                          </span>
                          <span className="font-semibold text-gray-900">
                            {selectedReport.lokasi}
                          </span>
                        </div>
                      </div>

                      {/* Deskripsi Kerusakan */}
                      <div>
                        <h4 className="text-xs font-bold text-gray-500 uppercase tracking-wider mb-2">
                          Deskripsi Lengkap Kerusakan
                        </h4>
                        <div className="p-4 rounded-2xl bg-gray-50/70 border border-gray-200/60 text-gray-800 leading-relaxed text-sm whitespace-pre-wrap">
                          {selectedReport.deskripsi}
                        </div>
                      </div>

                      {/* Lampiran Foto Bukti */}
                      <div>
                        <h4 className="text-xs font-bold text-gray-500 uppercase tracking-wider mb-2">
                          Lampiran Bukti Foto
                          {loadingDetailId === selectedReport.idRaw &&
                          selectedReport.fotoList.length === 0
                            ? ""
                            : ` (${selectedReport.jumlahFoto} Foto)`}
                        </h4>
                        {loadingDetailId === selectedReport.idRaw &&
                        selectedReport.fotoList.length === 0 ? (
                          <div className="p-4 rounded-xl bg-gray-50 border border-gray-200/60 text-xs text-gray-500 flex items-center gap-2">
                            <Loader2 className="w-4 h-4 animate-spin text-[#7A0C0C]" />
                            <span>Memuat lampiran foto bukti...</span>
                          </div>
                        ) : selectedReport.fotoList.length > 0 ? (
                          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                            {selectedReport.fotoList.map((fotoItem, idx) => {
                              const thumbUrl = getThumbnailFotoUrl(fotoItem, 480);
                              return (
                                <button
                                  key={idx}
                                  type="button"
                                  onClick={() =>
                                    setPreviewGallery({
                                      images: selectedReport.fotoList.map(getFotoUrl),
                                      index: idx,
                                      titlePrefix: "Foto Bukti",
                                    })
                                  }
                                  className="group relative h-28 rounded-xl overflow-hidden border border-gray-200 bg-gray-100 flex flex-col items-center justify-center text-xs hover:border-[#7A0C0C] transition-colors cursor-pointer"
                                >
                                  {/* eslint-disable-next-line @next/next/no-img-element */}
                                  <img
                                    src={thumbUrl}
                                    alt={`Foto bukti ${idx + 1}`}
                                    loading="lazy"
                                    decoding="async"
                                    className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-200"
                                  />
                                  <span className="absolute bottom-1 right-1 px-1.5 py-0.5 rounded bg-black/60 text-[10px] text-white font-medium">
                                    Foto #{idx + 1}
                                  </span>
                                </button>
                              );
                            })}
                          </div>
                        ) : (
                          <div className="p-4 rounded-xl bg-gray-50 border border-gray-200/60 text-xs text-gray-400 flex items-center gap-2">
                            <ImageIcon className="w-4 h-4 opacity-50" />
                            <span>Tidak ada foto terlampir pada laporan ini.</span>
                          </div>
                        )}
                      </div>
                    </>
                  )}

                  {/* Opsi Pemindahan Kategori Antar Unit (Khusus Admin BPS & BLU) */}
                  {canTransferSelected && transferTarget && (
                    <div className="p-4 rounded-2xl border border-amber-200/90 bg-amber-50/50 space-y-3">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div className="flex items-start gap-2.5">
                          <div className="w-8 h-8 rounded-xl bg-amber-100 text-amber-700 flex items-center justify-center shrink-0 mt-0.5">
                            <ArrowRightLeft className="w-4 h-4" />
                          </div>
                          <div>
                            <h4 className="text-xs sm:text-sm font-bold text-gray-900">
                              Salah Kategori? Pindahkan ke Admin {transferTarget.targetUnit}
                            </h4>
                            <p className="text-xs text-gray-600 mt-0.5 leading-relaxed">
                              Kirim tiket ini ke{" "}
                              <span className="font-semibold text-gray-800">
                                {transferTarget.targetUnitFull}
                              </span>{" "}
                              jika laporan seharusnya masuk kategori{" "}
                              <span className="font-semibold text-gray-800">
                                {transferTarget.targetKategori}
                              </span>
                              .
                            </p>
                          </div>
                        </div>

                        {!isTransferOpen && (
                          <button
                            type="button"
                            onClick={() => {
                              setTransferError(null);
                              setIsTransferOpen(true);
                            }}
                            className="w-full sm:w-auto shrink-0 min-h-[38px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl border border-amber-300 bg-white hover:bg-amber-100/70 text-amber-800 text-xs font-bold transition-colors cursor-pointer shadow-2xs"
                          >
                            <ArrowRightLeft className="w-3.5 h-3.5" />
                            <span>Pindahkan ke {transferTarget.targetUnit}</span>
                          </button>
                        )}
                      </div>

                      {isTransferOpen && (
                        <div className="pt-3 border-t border-amber-200/70 space-y-3">
                          <div className="flex flex-wrap items-center gap-2 text-xs">
                            <span className="px-2.5 py-1 rounded-lg bg-white border border-gray-200 font-semibold text-gray-700">
                              {transferTarget.sourceUnit} ({transferTarget.sourceKategori})
                            </span>
                            <ArrowRightLeft className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                            <span className="px-2.5 py-1 rounded-lg bg-[#7A0C0C]/10 border border-[#7A0C0C]/20 font-bold text-[#7A0C0C]">
                              {transferTarget.targetUnit} ({transferTarget.targetKategori})
                            </span>
                          </div>

                          <div>
                            <label
                              htmlFor="transfer-catatan"
                              className="block text-xs font-semibold text-gray-700 mb-1"
                            >
                              Catatan Pemindahan <span className="text-gray-400 font-normal">(opsional)</span>
                            </label>
                            <input
                              id="transfer-catatan"
                              type="text"
                              maxLength={500}
                              value={transferNote}
                              onChange={(e) => setTransferNote(e.target.value)}
                              disabled={transferLoading}
                              placeholder={`Contoh: Keluhan terkait ${transferTarget.targetKategori.toLowerCase()}, diteruskan ke ${transferTarget.targetUnit}`}
                              className="w-full px-3 py-2 rounded-xl border border-amber-200 bg-white text-xs sm:text-sm text-gray-800 placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-[#7A0C0C]/30 focus:border-[#7A0C0C]"
                            />
                          </div>

                          {transferError && (
                            <div className="flex items-center gap-2 px-3 py-2 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700">
                              <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                              <span>{transferError}</span>
                            </div>
                          )}

                          <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                setIsTransferOpen(false);
                                setTransferError(null);
                                setTransferNote("");
                              }}
                              disabled={transferLoading}
                              className="min-h-[38px] px-3.5 py-1.5 rounded-xl border border-gray-300 bg-white hover:bg-gray-50 text-gray-700 text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50"
                            >
                              Batal
                            </button>
                            <button
                              type="button"
                              onClick={handleConfirmTransfer}
                              disabled={transferLoading}
                              className="min-h-[38px] inline-flex items-center justify-center gap-1.5 px-4 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold shadow-xs transition-colors cursor-pointer disabled:opacity-60"
                            >
                              {transferLoading ? (
                                <>
                                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                  <span>Memindahkan...</span>
                                </>
                              ) : (
                                <>
                                  <Send className="w-3.5 h-3.5" />
                                  <span>Ya, Kirim ke Admin {transferTarget.targetUnit}</span>
                                </>
                              )}
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {/* Footer Modal */}
                <div className="p-4 sm:p-5 border-t border-gray-100 bg-gray-50/50 flex flex-col sm:flex-row items-center justify-end gap-3 shrink-0">
                  <button
                    type="button"
                    onClick={handleCloseDetailModal}
                    disabled={transferLoading}
                    className="w-full sm:w-auto min-h-[44px] px-5 py-2.5 rounded-xl border border-gray-300 bg-white text-gray-700 text-sm font-semibold hover:bg-gray-50 transition-colors cursor-pointer disabled:opacity-50"
                  >
                    Tutup
                  </button>
                  {!isReadOnly && (
                    <button
                      type="button"
                      onClick={() => {
                        const targetId = selectedReport.idRaw;
                        handleCloseDetailModal();
                        const query = new URLSearchParams({
                          id: String(targetId),
                        });
                        router.push(`/admin/ubah-status?${query.toString()}`);
                      }}
                      disabled={transferLoading}
                      className="w-full sm:w-auto min-h-[44px] px-6 py-2.5 rounded-xl bg-[#7A0C0C] text-white text-sm font-semibold hover:bg-[#6e1010] transition-colors shadow-xs flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                    >
                      <span>Tindak Lanjuti Tiket</span>
                      <ExternalLink className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      <ImagePreviewModal
        images={previewGallery?.images ?? []}
        activeIndex={previewGallery ? previewGallery.index : null}
        onClose={() => setPreviewGallery(null)}
        onChangeIndex={(nextIdx) =>
          setPreviewGallery((prev) => (prev ? { ...prev, index: nextIdx } : null))
        }
        titlePrefix={previewGallery?.titlePrefix ?? "Foto Bukti"}
      />
    </>
  );
}
