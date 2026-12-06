"use client";

import React, { useState, useEffect, useCallback, useMemo, useRef } from "react";
import PeriodFilter from "@/components/PeriodFilter";
import { NetworkErrorAlert } from "@/components/NetworkErrorAlert";
import { useAuth } from "@/context/AuthContext";
import { isReadOnlyAdmin } from "@/lib/admin-positions";
import { adminLaporanApi } from "@/lib/api";
import { getCurrentAuthUser } from "@/lib/auth";
import { formatUserFriendlyError } from "@/lib/networkError";
import { getReporterIdentityLabel } from "@/lib/reporterIdentity";
import {
  Send, Search, X, CheckCircle2, Settings, Flag,
  RefreshCw, Download, FileSpreadsheet, FileText,
  ChevronDown, ChevronUp,
} from "lucide-react";
import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";
import { getFotoList, getFotoUrl } from "@/lib/laporanPhoto";

// ─── Types ────────────────────────────────────────────────────────────────────

interface BulanData {
  bulan: string;
  bulan_en: string;
  key: string;
  masuk: number;
  selesai: number;
}

interface LokasiData {
  nama: string;
  jumlah: number;
}

interface LaporanItem {
  id_laporan: number;
  nim: string;
  nama_pelapor?: string;
  kategori_laporan: string;
  deskripsi: string;
  tanggal_kejadian: string;
  tanggal_buat: string;
  tanggal_rubah?: string | null;
  lokasi_kampus?: string | null;
  lokasi: string;
  foto?: string | string[] | null;
  status_terkini: string;
}

interface RekapData {
  total_laporan: number;
  total_selesai: number;
  total_aktif: number;
  total_ditolak: number;
  persentase_selesai: number;
  rata_resolusi_jam: number | null;
  tingkat_sla: number | null;
  sla_target_jam: number;
  selesai_dalam_sla: number;
  kepuasan_score: number | null;
  realisasi_anggaran: number;
  budget_target: number;
  pct_anggaran: number;
  per_status: {
    Terkirim: number;
    Diverifikasi: number;
    Diproses: number;
    Selesai: number;
    Ditolak: number;
  };
  per_kategori: { Fasilitas: number; Kebersihan: number };
  per_bulan: BulanData[];
  top_lokasi: LokasiData[];
  dominasi_lokasi: string | null;
  laporan_terbaru?: LaporanItem[];
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function pct(count: number, total: number) {
  if (total === 0) return 0;
  return Math.round((count / total) * 100);
}

function fmtDate(dateStr: string) {
  try {
    const d = new Date(dateStr);
    return d.toLocaleDateString("id-ID", {
      day: "2-digit", month: "short", year: "numeric",
      hour: "2-digit", minute: "2-digit",
    }).replace(",", "");
  } catch { return dateStr; }
}

// ─── Status badge ─────────────────────────────────────────────────────────────

const STATUS_BADGE: Record<string, { label: string; cls: string }> = {
  "Terkirim":          { label: "Terkirim",           cls: "bg-orange-50 text-orange-600 border-orange-200" },
  "Sedang Diverifikasi": { label: "Sedang Diverifikasi", cls: "bg-blue-50 text-blue-600 border-blue-200" },
  "Terverifikasi":     { label: "Terverifikasi",      cls: "bg-teal-50 text-teal-600 border-teal-200" },
  "Diverifikasi":      { label: "Terverifikasi",      cls: "bg-teal-50 text-teal-600 border-teal-200" },
  "Diproses":          { label: "Diproses",           cls: "bg-purple-50 text-purple-600 border-purple-200" },
  "Proses":            { label: "Diproses",           cls: "bg-purple-50 text-purple-600 border-purple-200" },
  "Selesai":           { label: "Selesai",            cls: "bg-green-50 text-green-600 border-green-200" },
  "Ditolak":           { label: "Ditolak",            cls: "bg-red-50 text-red-600 border-red-200" },
};

function StatusBadge({ status }: { status: string }) {
  const b = STATUS_BADGE[status] ?? { label: status, cls: "bg-gray-50 text-gray-600 border-gray-200" };
  return (
    <span className={`inline-flex items-center px-2.5 py-1 rounded-full text-[11px] font-semibold border ${b.cls}`}>
      {b.label}
    </span>
  );
}

// ─── Kategori icon ────────────────────────────────────────────────────────────

function KategoriIcon({ kategori }: { kategori: string }) {
  const isF = kategori === "Fasilitas";
  return (
    <div className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${isF ? "bg-blue-50" : "bg-green-50"}`}>
      {isF
        ? <Settings className="w-4 h-4 text-blue-500" />
        : <Flag className="w-4 h-4 text-green-500" />
      }
    </div>
  );
}

// ─── Donut Chart ──────────────────────────────────────────────────────────────

interface DonutSegment {
  value: number;
  color: string;
}

function DonutChart({ segments, total, cx = 90, cy = 90, r = 65, stroke = 22 }: {
  segments: DonutSegment[];
  total: number;
  cx?: number; cy?: number; r?: number; stroke?: number;
}) {
  const circumference = 2 * Math.PI * r;
  let offset = 0;
  const arcs = segments.map((s) => {
    const frac = total > 0 ? s.value / total : 0;
    const dash = frac * circumference;
    const arc = { ...s, dash, offset: circumference - offset, frac };
    offset += dash;
    return arc;
  });

  return (
    <svg width={cx * 2} height={cy * 2} viewBox={`0 0 ${cx * 2} ${cy * 2}`}>
      {total === 0 ? (
        <circle cx={cx} cy={cy} r={r} fill="none" stroke="#e5e7eb" strokeWidth={stroke} />
      ) : (
        arcs.map((arc, i) => (
          <circle
            key={i} cx={cx} cy={cy} r={r}
            fill="none"
            stroke={arc.color}
            strokeWidth={stroke}
            strokeDasharray={`${arc.dash} ${circumference - arc.dash}`}
            strokeDashoffset={arc.offset}
            transform={`rotate(-90 ${cx} ${cy})`}
          />
        ))
      )}
      <text x={cx} y={cy - 6} textAnchor="middle" fontSize="22" fontWeight="800" fill="#111827">{total}</text>
      <text x={cx} y={cy + 14} textAnchor="middle" fontSize="11" fontWeight="600" fill="#6b7280">TOTAL</text>
    </svg>
  );
}

// ─── Line/Area Chart ──────────────────────────────────────────────────────────

function TrenLineChart({ data }: { data: BulanData[] }) {
  const [hoveredIdx, setHoveredIdx] = React.useState<number | null>(null);

  if (!data || data.length === 0) {
    return (
      <div className="flex items-center justify-center h-44 text-gray-400 text-sm">
        Belum ada data tren bulanan
      </div>
    );
  }

  const W = 560, H = 210, PAD_L = 38, PAD_B = 34, PAD_T = 24, PAD_R = 16;
  const chartW = W - PAD_L - PAD_R;
  const chartH = H - PAD_T - PAD_B;

  const allVals = data.flatMap((d) => [d.masuk, d.selesai]);
  const maxVal = Math.max(...allVals, 1);
  const totalMasuk = data.reduce((s, d) => s + d.masuk, 0);
  const totalSelesai = data.reduce((s, d) => s + d.selesai, 0);

  const xStep = data.length > 1 ? chartW / (data.length - 1) : chartW / 2;

  const pts = (key: "masuk" | "selesai") =>
    data.map((d, i) => ({
      x: PAD_L + i * xStep,
      y: PAD_T + chartH - (d[key] / maxVal) * chartH,
      val: d[key],
      label: d.bulan_en || d.bulan.slice(0, 3),
    }));

  const toPath = (points: { x: number; y: number }[]) => {
    if (points.length === 0) return "";
    if (points.length === 1) return `M ${points[0].x} ${points[0].y}`;
    let d = `M ${points[0].x} ${points[0].y}`;
    for (let i = 1; i < points.length; i++) {
      const cp1x = (points[i - 1].x + points[i].x) / 2;
      d += ` C ${cp1x} ${points[i - 1].y}, ${cp1x} ${points[i].y}, ${points[i].x} ${points[i].y}`;
    }
    return d;
  };

  const toArea = (points: { x: number; y: number }[]) => {
    const base = PAD_T + chartH;
    if (points.length === 0) return "";
    let d = `M ${points[0].x} ${base} L ${points[0].x} ${points[0].y}`;
    for (let i = 1; i < points.length; i++) {
      const cp1x = (points[i - 1].x + points[i].x) / 2;
      d += ` C ${cp1x} ${points[i - 1].y}, ${cp1x} ${points[i].y}, ${points[i].x} ${points[i].y}`;
    }
    d += ` L ${points[points.length - 1].x} ${base} Z`;
    return d;
  };

  const masukPts = pts("masuk");
  const selesaiPts = pts("selesai");

  // Rounded y-axis ticks
  const yTickCount = 4;
  const yTicks = Array.from({ length: yTickCount + 1 }, (_, i) => i / yTickCount);

  const hovered = hoveredIdx !== null ? data[hoveredIdx] : null;

  return (
    <div className="w-full flex flex-col gap-2">
      {/* Summary pills */}
      <div className="flex items-center gap-2 flex-wrap">
        <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-50 border border-emerald-100">
          <span className="w-2 h-2 rounded-full bg-emerald-500 inline-block" />
          <span className="text-[10px] font-semibold text-emerald-700">Total Masuk</span>
          <span className="text-[13px] font-extrabold text-emerald-800 ml-0.5">{totalMasuk}</span>
        </div>
        <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-blue-50 border border-blue-100">
          <span className="w-2 h-2 rounded-full bg-blue-500 inline-block" />
          <span className="text-[10px] font-semibold text-blue-700">Total Selesai</span>
          <span className="text-[13px] font-extrabold text-blue-800 ml-0.5">{totalSelesai}</span>
        </div>
        {totalMasuk > 0 && (
          <div className="ml-auto text-[10px] font-semibold text-gray-400">
            Selesai:{" "}
            <span className="text-gray-700 font-bold">
              {Math.round((totalSelesai / totalMasuk) * 100)}%
            </span>
          </div>
        )}
      </div>

      {/* Tooltip */}
      {hovered && (
        <div className="flex items-center gap-3 px-3 py-1.5 rounded-lg bg-gray-900 text-white text-[11px] font-semibold w-fit">
          <span className="text-gray-400">{hovered.bulan_en || hovered.bulan}</span>
          <span className="flex items-center gap-1">
            <span className="w-2 h-2 rounded-full bg-emerald-400 inline-block" />
            Masuk: <b>{hovered.masuk}</b>
          </span>
          <span className="flex items-center gap-1">
            <span className="w-2 h-2 rounded-full bg-blue-400 inline-block" />
            Selesai: <b>{hovered.selesai}</b>
          </span>
        </div>
      )}
      {!hovered && (
        <div className="text-[10px] text-gray-400 italic">Arahkan kursor ke titik data untuk detail</div>
      )}

      {/* SVG Chart */}
      <div className="w-full overflow-x-auto">
        <svg
          width="100%"
          viewBox={`0 0 ${W} ${H}`}
          preserveAspectRatio="xMidYMid meet"
          style={{ overflow: "visible" }}
        >
          <defs>
            <linearGradient id="gradMasukV2" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#10b981" stopOpacity="0.22" />
              <stop offset="100%" stopColor="#10b981" stopOpacity="0.02" />
            </linearGradient>
            <linearGradient id="gradSelesaiV2" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#3b82f6" stopOpacity="0.16" />
              <stop offset="100%" stopColor="#3b82f6" stopOpacity="0.02" />
            </linearGradient>
          </defs>

          {/* Chart background */}
          <rect x={PAD_L} y={PAD_T} width={chartW} height={chartH}
            fill="#fafafa" rx="6" />

          {/* Horizontal grid lines + Y labels */}
          {yTicks.map((t) => {
            const y = PAD_T + chartH - t * chartH;
            const val = Math.round(t * maxVal);
            return (
              <g key={t}>
                <line
                  x1={PAD_L} y1={y} x2={W - PAD_R} y2={y}
                  stroke={t === 0 ? "#d1d5db" : "#e5e7eb"}
                  strokeWidth={t === 0 ? 1.2 : 0.7}
                  strokeDasharray={t > 0 ? "4 3" : ""}
                />
                <text x={PAD_L - 6} y={y + 4}
                  fontSize="10" fill="#9ca3af" textAnchor="end" fontWeight="600">
                  {val}
                </text>
              </g>
            );
          })}

          {/* Vertical guide per column */}
          {masukPts.map((p, i) => (
            <line key={`vg${i}`}
              x1={p.x} y1={PAD_T} x2={p.x} y2={PAD_T + chartH}
              stroke={hoveredIdx === i ? "#d1d5db" : "#f3f4f6"}
              strokeWidth={hoveredIdx === i ? 1.2 : 0.6} />
          ))}

          {/* Area fills */}
          <path d={toArea(masukPts)} fill="url(#gradMasukV2)" />
          <path d={toArea(selesaiPts)} fill="url(#gradSelesaiV2)" />

          {/* Lines */}
          <path d={toPath(masukPts)} fill="none" stroke="#10b981"
            strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
          <path d={toPath(selesaiPts)} fill="none" stroke="#3b82f6"
            strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"
            strokeDasharray="6 3" />

          {/* Masuk dots + value labels */}
          {masukPts.map((p, i) => (
            <g key={`m${i}`}
              onMouseEnter={() => setHoveredIdx(i)}
              onMouseLeave={() => setHoveredIdx(null)}
              style={{ cursor: "pointer" }}>
              {/* Invisible hit area */}
              <circle cx={p.x} cy={p.y} r="14" fill="transparent" />
              {/* Glow on hover */}
              {hoveredIdx === i && (
                <circle cx={p.x} cy={p.y} r="9" fill="#10b981" fillOpacity="0.15" />
              )}
              {/* Dot */}
              <circle cx={p.x} cy={p.y} r="4.5" fill="#10b981"
                stroke="#fff" strokeWidth="2" />
              {/* Value label above */}
              <text x={p.x} y={p.y - 10}
                fontSize="11" fill="#059669"
                textAnchor="middle" fontWeight="800">
                {p.val}
              </text>
            </g>
          ))}

          {/* Selesai dots + value labels */}
          {selesaiPts.map((p, i) => (
            <g key={`s${i}`}
              onMouseEnter={() => setHoveredIdx(i)}
              onMouseLeave={() => setHoveredIdx(null)}
              style={{ cursor: "pointer" }}>
              <circle cx={p.x} cy={p.y} r="14" fill="transparent" />
              {hoveredIdx === i && (
                <circle cx={p.x} cy={p.y} r="8" fill="#3b82f6" fillOpacity="0.12" />
              )}
              <circle cx={p.x} cy={p.y} r="4"
                fill="#fff" stroke="#3b82f6" strokeWidth="2.5" />
              {p.val > 0 && (
                <text x={p.x} y={p.y + 18}
                  fontSize="11" fill="#2563eb"
                  textAnchor="middle" fontWeight="800">
                  {p.val}
                </text>
              )}
            </g>
          ))}

          {/* X-axis bulan labels */}
          {data.map((d, i) => {
            const x = PAD_L + i * xStep;
            return (
              <text key={i} x={x} y={H - 10}
                fontSize="11" fill={hoveredIdx === i ? "#374151" : "#6b7280"}
                textAnchor="middle" fontWeight={hoveredIdx === i ? "800" : "600"}>
                {d.bulan_en || d.bulan.slice(0, 3)}
              </text>
            );
          })}

          {/* X-axis baseline */}
          <line x1={PAD_L} y1={PAD_T + chartH}
            x2={W - PAD_R} y2={PAD_T + chartH}
            stroke="#d1d5db" strokeWidth="1.2" />
        </svg>
      </div>
    </div>
  );
}



// ─── Halaman Utama ─────────────────────────────────────────────────────────────

export default function AdminRekapPage() {
  const { user: contextUser } = useAuth();
  const [storedAdminUser] = useState(() => getCurrentAuthUser("admin"));
  const adminUser = contextUser?.role === "Admin" ? contextUser : storedAdminUser;
  const canViewLaporanPerLokasi = useMemo(
    () => isReadOnlyAdmin(adminUser),
    [adminUser]
  );

  const [selectedMonth, setSelectedMonth] = useState("Semua");
  const [selectedYear, setSelectedYear]   = useState("2026");
  const [rekapData, setRekapData]         = useState<RekapData | null>(null);
  const [laporanTerbaru, setLaporanTerbaru] = useState<LaporanItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [exporting, setExporting] = useState<"pdf" | "excel" | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);
  const [showAllLokasi, setShowAllLokasi] = useState(false);
  const [showAllLaporan, setShowAllLaporan] = useState(false);
  const [expandedReportId, setExpandedReportId] = useState<number | null>(null);
  const filterVersionRef = useRef(0);

  const handleMonthChange = useCallback((month: string) => {
    filterVersionRef.current += 1;
    setExportError(null);
    setSelectedMonth(month);
  }, []);

  const handleYearChange = useCallback((year: string) => {
    filterVersionRef.current += 1;
    setExportError(null);
    setSelectedYear(year);
  }, []);

  const fetchRekap = useCallback(async () => {
    setLoading(true);
    setError(null);
    setExportError(null);
    setShowAllLaporan(false);
    setExpandedReportId(null);
    try {
      const params: { bulan?: string; tahun?: string; limit_terbaru?: number } = { limit_terbaru: 100 };
      if (selectedMonth !== "Semua" && selectedYear !== "Semua") params.bulan = `${selectedYear}-${selectedMonth}`;
      else if (selectedYear !== "Semua") params.tahun = selectedYear;
      const data = await adminLaporanApi.getRekap(params);
      setRekapData(data);
      setLaporanTerbaru(Array.isArray(data?.laporan_terbaru) ? data.laporan_terbaru : []);
    } catch (err: unknown) {
      setError(
        formatUserFriendlyError(
          err,
          "load",
          "Gagal memuat data rekap. Silakan coba lagi."
        )
      );
    } finally {
      setLoading(false);
    }
  }, [selectedMonth, selectedYear]);

  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        const params: { bulan?: string; tahun?: string; limit_terbaru?: number } = { limit_terbaru: 100 };
        if (selectedMonth !== "Semua" && selectedYear !== "Semua") params.bulan = `${selectedYear}-${selectedMonth}`;
        else if (selectedYear !== "Semua") params.tahun = selectedYear;
        const data = await adminLaporanApi.getRekap(params);
        if (!active) return;
        setRekapData(data);
        setLaporanTerbaru(Array.isArray(data?.laporan_terbaru) ? data.laporan_terbaru : []);
      } catch (err: unknown) {
        if (active) {
          setError(
            formatUserFriendlyError(
              err,
              "load",
              "Gagal memuat data rekap. Silakan coba lagi."
            )
          );
        }
      } finally {
        if (active) setLoading(false);
      }
    };

    void load();
    return () => {
      active = false;
    };
  }, [selectedMonth, selectedYear]);

  const monthNames: Record<string, string> = {
    Semua: "Semua Bulan", "01": "Januari", "02": "Februari", "03": "Maret", "04": "April",
    "05": "Mei", "06": "Juni", "07": "Juli", "08": "Agustus", "09": "September",
    "10": "Oktober", "11": "November", "12": "Desember",
  };
  const periodLabel = `${monthNames[selectedMonth] || selectedMonth}${selectedYear !== "Semua" ? " " + selectedYear : ""}`;
  const d = rekapData;

  // Donut segments
  const donutSegments = d ? [
    { value: d.per_status.Terkirim,    color: "#f97316" }, // orange
    { value: d.per_status.Diverifikasi, color: "#3b82f6" }, // blue
    { value: d.per_status.Ditolak,     color: "#ef4444" }, // red
    { value: d.per_status.Selesai,     color: "#10b981" }, // green
    { value: d.per_status.Diproses,    color: "#8b5cf6" }, // purple
  ] : [];

  // Status cards data (6 cards, 3+3)
  const statusCards = d ? [
    {
      label: "Terkirim",
      count: d.per_status.Terkirim,
      pctVal: pct(d.per_status.Terkirim, d.total_laporan),
      iconBg: "bg-orange-100",
      iconColor: "text-orange-500",
      Icon: Send,
      accentColor: "#f97316",
    },
    {
      label: "Sedang Diverifikasi",
      count: d.per_status.Diverifikasi,
      pctVal: pct(d.per_status.Diverifikasi, d.total_laporan),
      iconBg: "bg-blue-100",
      iconColor: "text-blue-500",
      Icon: Search,
      accentColor: "#3b82f6",
    },
    {
      label: "Ditolak",
      count: d.per_status.Ditolak,
      pctVal: pct(d.per_status.Ditolak, d.total_laporan),
      iconBg: "bg-red-100",
      iconColor: "text-red-500",
      Icon: X,
      accentColor: "#ef4444",
    },
    {
      label: "Terverifikasi",
      count: d.per_status.Diverifikasi,
      pctVal: pct(d.per_status.Diverifikasi, d.total_laporan),
      iconBg: "bg-teal-100",
      iconColor: "text-teal-500",
      Icon: CheckCircle2,
      accentColor: "#14b8a6",
    },
    {
      label: "Diproses",
      count: d.per_status.Diproses,
      pctVal: pct(d.per_status.Diproses, d.total_laporan),
      iconBg: "bg-purple-100",
      iconColor: "text-purple-500",
      Icon: Settings,
      accentColor: "#8b5cf6",
    },
    {
      label: "Selesai",
      count: d.per_status.Selesai,
      pctVal: pct(d.per_status.Selesai, d.total_laporan),
      iconBg: "bg-green-100",
      iconColor: "text-green-500",
      Icon: Flag,
      accentColor: "#10b981",
    },
  ] : [];

  // Hanya 2 kategori real sesuai data sistem
  const categoryItems = d ? [
    { label: "Fasilitas",  count: d.per_kategori.Fasilitas,  color: "#3b82f6" },
    { label: "Kebersihan", count: d.per_kategori.Kebersihan, color: "#f97316" },
  ] : [];

  const categoryTotal = d ? (d.per_kategori.Fasilitas + d.per_kategori.Kebersihan) || 1 : 1;

  const handleExport = async (format: "pdf" | "excel") => {
    const requestFilterVersion = filterVersionRef.current;
    setExporting(format);
    setExportError(null);
    try {
      const firstPage = await adminLaporanApi.getAllWithPagination({
        page: 1,
        per_page: 100,
        include_foto: true,
      });
      const reports = [...firstPage.data];
      for (let page = 2; page <= firstPage.last_page; page++) {
        const result = await adminLaporanApi.getAllWithPagination({
          page,
          per_page: 100,
          include_foto: true,
        });
        reports.push(...result.data);
      }

      const filteredReports = reports.filter((report) => {
        const date = report.tanggal_buat.slice(0, 10);
        if (selectedYear !== "Semua" && date.slice(0, 4) !== selectedYear) return false;
        if (selectedMonth !== "Semua" && date.slice(5, 7) !== selectedMonth) return false;
        return true;
      });

      if (filteredReports.length === 0) {
        throw new Error("Tidak ada laporan pada periode yang dipilih.");
      }

      const getExportPhotoUrls = (foto?: string | string[] | null): string[] =>
        getFotoList(foto)
          .map(getFotoUrl)
          .filter((url) => /^https?:\/\//i.test(url));

      const filenamePeriod = periodLabel.toLowerCase().replace(/[^a-z0-9]+/g, "-");
      if (format === "pdf") {
        const pdf = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });
        pdf.setFontSize(15);
        pdf.text("Rekap Laporan", 10, 14);
        pdf.setFontSize(9);
        pdf.text(`Periode: ${periodLabel} | Total: ${filteredReports.length} laporan`, 10, 20);
        let pageNumber = 0;
        autoTable(pdf, {
          startY: 25,
          head: [[
            "ID", "NIM / NIP", "Nama Pelapor", "Kategori", "Deskripsi",
            "Tgl. Kejadian", "Tgl. Dibuat", "Kampus", "Lokasi", "Status",
            "URL Bukti Gambar",
          ]],
          body: filteredReports.map((report) => {
            const photoUrls = getExportPhotoUrls(report.foto);
            const photoText = photoUrls.length > 0 ? photoUrls.join("\n") : "-";

            return [
              report.id_laporan,
              report.nim
                ? `${getReporterIdentityLabel(report.nim)}: ${report.nim}`
                : "-",
              report.nama_pelapor || "-",
              report.kategori_laporan,
              report.deskripsi,
              report.tanggal_kejadian,
              report.tanggal_buat,
              report.lokasi_kampus || "-",
              report.lokasi,
              report.status_terkini,
              photoText,
            ];
          }),
          styles: { fontSize: 7, cellPadding: 2, overflow: "linebreak" },
          columnStyles: {
            0: { cellWidth: 10 },
            1: { cellWidth: 18 },
            2: { cellWidth: 26 },
            3: { cellWidth: 16 },
            4: { cellWidth: 40 },
            5: { cellWidth: 20 },
            6: { cellWidth: 20 },
            7: { cellWidth: 18 },
            8: { cellWidth: 24 },
            9: { cellWidth: 18 },
            10: { cellWidth: 65 },
          },
          headStyles: { fillColor: [122, 12, 12] },
          didDrawCell: (data) => {
            if (data.section === "body" && data.column.index === 10) {
              const report = filteredReports[data.row.index];
              if (report) {
                const urls = getExportPhotoUrls(report.foto);
                if (urls.length > 0) {
                  pdf.link(data.cell.x, data.cell.y, data.cell.width, data.cell.height, { url: urls[0] });
                }
              }
            }
          },
          didDrawPage: () => {
            pageNumber += 1;
            pdf.setFontSize(8);
            pdf.text(
              `Halaman ${pageNumber}`,
              pdf.internal.pageSize.getWidth() - 10,
              pdf.internal.pageSize.getHeight() - 5,
              { align: "right" },
            );
          },
        });
        pdf.save(`rekap-laporan-${filenamePeriod}.pdf`);
      } else {
        const ExcelJS = await import("exceljs");
        const workbook = new ExcelJS.Workbook();
        workbook.creator = "Lapor Sadhar";
        const worksheet = workbook.addWorksheet("Rekap Laporan");
        worksheet.columns = [
          { header: "ID Laporan", key: "id", width: 14 },
          { header: "NIM / NIP", key: "nim", width: 24 },
          { header: "Nama Pelapor", key: "nama", width: 28 },
          { header: "Kategori", key: "kategori", width: 18 },
          { header: "Deskripsi", key: "deskripsi", width: 45 },
          { header: "Tanggal Kejadian", key: "tanggalKejadian", width: 22 },
          { header: "Tanggal Dibuat", key: "tanggalDibuat", width: 22 },
          { header: "Kampus", key: "kampus", width: 20 },
          { header: "Lokasi", key: "lokasi", width: 28 },
          { header: "Status", key: "status", width: 22 },
          { header: "URL Bukti Gambar", key: "urlGambar", width: 45 },
        ];
        worksheet.addRows(filteredReports.map((report) => {
          const photoUrls = getExportPhotoUrls(report.foto);
          let urlGambarValue: unknown = "-";
          if (photoUrls.length === 1) {
            urlGambarValue = { text: photoUrls[0], hyperlink: photoUrls[0], tooltip: "Buka bukti gambar" };
          } else if (photoUrls.length > 1) {
            urlGambarValue = { text: photoUrls.join("\n"), hyperlink: photoUrls[0], tooltip: "Buka bukti gambar" };
          }

          return {
            id: report.id_laporan,
            nim: report.nim
              ? `${getReporterIdentityLabel(report.nim)}: ${report.nim}`
              : "-",
            nama: report.nama_pelapor || "-",
            kategori: report.kategori_laporan,
            deskripsi: report.deskripsi,
            tanggalKejadian: report.tanggal_kejadian,
            tanggalDibuat: report.tanggal_buat,
            kampus: report.lokasi_kampus || "-",
            lokasi: report.lokasi,
            status: report.status_terkini,
            urlGambar: urlGambarValue,
          };
        }));
        worksheet.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } };
        worksheet.getRow(1).fill = {
          type: "pattern",
          pattern: "solid",
          fgColor: { argb: "FF7A0C0C" },
        };
        worksheet.views = [{ state: "frozen", ySplit: 1 }];
        worksheet.autoFilter = "A1:K1";
        worksheet.getColumn("urlGambar").alignment = { wrapText: true, vertical: "middle" };
        worksheet.eachRow((row, rowNumber) => {
          if (rowNumber > 1) {
            const cell = row.getCell("urlGambar");
            const val = cell.value as unknown;
            if (val && typeof val === "object" && "hyperlink" in (val as Record<string, unknown>)) {
              cell.font = { color: { argb: "FF0563C1" }, underline: true };
            }
          }
        });

        const buffer = await workbook.xlsx.writeBuffer();
        const blob = new Blob([buffer], {
          type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        });
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.href = url;
        link.download = `rekap-laporan-${filenamePeriod}.xlsx`;
        link.click();
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      }
    } catch (err: unknown) {
      if (filterVersionRef.current === requestFilterVersion) {
        setExportError(err instanceof Error ? err.message : "Gagal mengekspor laporan.");
      }
    } finally {
      setExporting(null);
    }
  };

  return (
    <div className="flex-1 w-full bg-[#F8F9FA] flex flex-col font-sans text-slate-800 antialiased">
      <main className="flex-1 w-full max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-5 space-y-4">

        {/* Period header */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="text-sm font-semibold text-gray-700">{periodLabel}</span>
            <PeriodFilter
              selectedMonth={selectedMonth}
              selectedYear={selectedYear}
              onMonthChange={handleMonthChange}
              onYearChange={handleYearChange}
            />
            <button onClick={fetchRekap} disabled={loading}
              className="w-7 h-7 flex items-center justify-center rounded-lg text-gray-400 hover:text-[#7A0C0C] hover:bg-red-50 transition-colors">
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-semibold text-slate-500">Ekspor laporan</span>
            <button
              onClick={() => void handleExport("pdf")}
              disabled={loading || exporting !== null}
              className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-white px-3 py-2 text-xs font-semibold text-[#7A0C0C] transition-colors hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {exporting === "pdf" ? <Download className="h-3.5 w-3.5 animate-bounce" /> : <FileText className="h-3.5 w-3.5" />}
              PDF
            </button>
            <button
              onClick={() => void handleExport("excel")}
              disabled={loading || exporting !== null}
              className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-white px-3 py-2 text-xs font-semibold text-emerald-700 transition-colors hover:bg-emerald-50 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {exporting === "excel" ? <Download className="h-3.5 w-3.5 animate-bounce" /> : <FileSpreadsheet className="h-3.5 w-3.5" />}
              Excel
            </button>
          </div>
        </div>
        {exportError && (
          <p role="alert" className="text-xs font-medium text-red-600">{exportError}</p>
        )}

        {/* Loading / Error */}
        {loading ? (
          <div className="flex flex-col items-center justify-center py-24 gap-4">
            <div className="w-12 h-12 border-4 border-[#7A0C0C]/20 border-t-[#7A0C0C] rounded-full animate-spin" />
            <p className="text-sm text-gray-500">Memuat data rekap...</p>
          </div>
        ) : error ? (
          <div className="py-12 max-w-xl mx-auto">
            <NetworkErrorAlert
              title="Gagal Memuat Data Rekap"
              message={error}
              onRetry={fetchRekap}
              retrying={loading}
            />
          </div>
        ) : !d ? null : (
          <>
            {/* ═══ ROW 1 — 6 STATUS CARDS (3 + 3) ═══════════════════════════ */}
            <section className="grid grid-cols-3 gap-3">
              {statusCards.map((card) => (
                <div key={card.label}
                  className="bg-white rounded-2xl border border-slate-200/80 shadow-2xs hover:shadow-sm transition-all duration-300 hover:-translate-y-0.5 flex flex-col gap-2 overflow-hidden"
                  style={{ borderLeft: `3px solid ${card.accentColor}` }}>
                  <div className="p-3.5 flex flex-col gap-2">
                    <div className="flex items-center justify-between">
                      <p className="text-[10px] font-bold text-gray-500 uppercase tracking-wide leading-tight">{card.label}</p>
                      <div className={`w-8 h-8 rounded-xl ${card.iconBg} flex items-center justify-center shrink-0 shadow-sm`}>
                        <card.Icon className={`w-4 h-4 ${card.iconColor}`} />
                      </div>
                    </div>
                    <p className="text-3xl font-black text-gray-900 leading-none">{card.count}</p>
                    <div className="flex items-center gap-1.5">
                      <div className="flex-1 h-1 rounded-full bg-gray-100 overflow-hidden">
                        <div className="h-full rounded-full transition-all duration-700"
                          style={{ width: `${card.pctVal}%`, background: card.accentColor, opacity: 0.7 }} />
                      </div>
                      <p className="text-[10px] font-bold shrink-0" style={{ color: card.accentColor }}>
                        {card.pctVal}%
                      </p>
                    </div>
                  </div>
                </div>
              ))}
            </section>

            {/* ═══ ROW 2 — TREN CHART + DONUT STATUS + KATEGORI ══════════════ */}
            <section className="grid grid-cols-1 lg:grid-cols-3 gap-4">

              {/* Tren Laporan per Bulan */}
              <div className="bg-white rounded-2xl border border-slate-200/80 shadow-2xs hover:shadow-sm transition-all duration-300 p-5">
                <div className="flex items-center justify-between mb-4 pb-3 border-b border-gray-100">
                  <div>
                    <h2 className="text-sm font-bold text-gray-900">Tren Laporan per Bulan</h2>
                    <p className="text-[10px] text-gray-400 mt-0.5">Masuk vs Selesai</p>
                  </div>
                  <span className="text-[10px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-100 px-2.5 py-1 rounded-lg">Per Bulan</span>
                </div>
                <TrenLineChart data={d.per_bulan} />
              </div>

              {/* Donut — Laporan Berdasarkan Status */}
              <div className="bg-white rounded-2xl border border-slate-200/80 shadow-2xs hover:shadow-sm transition-all duration-300 p-5">
                <div className="flex items-center justify-between mb-4 pb-3 border-b border-gray-100">
                  <div>
                    <h2 className="text-sm font-bold text-gray-900">Laporan Berdasarkan Status</h2>
                    <p className="text-[10px] text-gray-400 mt-0.5">Distribusi semua status</p>
                  </div>
                </div>
                <div className="flex items-center gap-4">
                  <div className="shrink-0">
                    <DonutChart segments={donutSegments} total={d.total_laporan} />
                  </div>
                  <div className="flex-1 space-y-2.5 min-w-0">
                    {[
                      { label: "Terkirim",    count: d.per_status.Terkirim,    color: "#f97316" },
                      { label: "Diverifikasi", count: d.per_status.Diverifikasi, color: "#3b82f6" },
                      { label: "Ditolak",    count: d.per_status.Ditolak,     color: "#ef4444" },
                      { label: "Terverifikasi", count: d.per_status.Diverifikasi, color: "#10b981" },
                      { label: "Diproses",   count: d.per_status.Diproses,    color: "#8b5cf6" },
                      { label: "Selesai",    count: d.per_status.Selesai,     color: "#6ee7b7" },
                    ].map((item) => (
                      <div key={item.label} className="flex items-center gap-2 group">
                        <span className="w-2 h-2 rounded-full shrink-0" style={{ background: item.color }} />
                        <span className="text-[10px] text-gray-600 truncate flex-1 group-hover:text-gray-900 transition-colors">{item.label}</span>
                        <span className="text-[11px] font-extrabold text-gray-900 shrink-0">{item.count}</span>
                        <span className="text-[10px] text-gray-400 shrink-0 tabular-nums">({pct(item.count, d.total_laporan)}%)</span>
                      </div>
                    ))}
                  </div>
                </div>
                <p className="text-[10px] text-gray-400 mt-3 pt-3 border-t border-gray-100 flex items-center gap-1">
                  <span className="w-1.5 h-1.5 rounded-full bg-green-400 inline-block animate-pulse" />
                  Diperbarui realtime • USD Kampus I, II, III &amp; IV
                </p>
              </div>

              {/* Kategori Laporan */}
              <div className="bg-white rounded-2xl border border-slate-200/80 shadow-2xs hover:shadow-sm transition-all duration-300 p-5">
                <div className="flex items-center justify-between mb-4 pb-3 border-b border-gray-100">
                  <div>
                    <h2 className="text-sm font-bold text-gray-900">Laporan per Kategori</h2>
                    <p className="text-[10px] text-gray-400 mt-0.5">Distribusi jenis laporan</p>
                  </div>
                  <span className="text-[10px] font-bold text-blue-700 bg-blue-50 border border-blue-100 px-2.5 py-1 rounded-lg">Semua Waktu</span>
                </div>
                <div className="space-y-3.5">
                  {categoryItems.map((item) => {
                    const barPct = Math.round((item.count / categoryTotal) * 100);
                    return (
                      <div key={item.label} className="group">
                        <div className="flex justify-between mb-1.5">
                          <div className="flex items-center gap-1.5">
                            <span className="w-2 h-2 rounded-full shrink-0" style={{ background: item.color }} />
                            <span className="text-[11px] font-semibold text-gray-700 group-hover:text-gray-900 transition-colors">{item.label}</span>
                          </div>
                          <span className="text-[11px] font-extrabold text-gray-900 tabular-nums">
                            {item.count}
                            <span className="text-gray-400 font-normal ml-1">({barPct}%)</span>
                          </span>
                        </div>
                        <div className="h-2 rounded-full bg-gray-100 overflow-hidden">
                          <div
                            className="h-full rounded-full transition-all duration-700"
                            style={{ width: `${barPct}%`, background: item.color, opacity: 0.85 }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </section>

            {/* ═══ ROW 3 — LOKASI (WR II / Kepala BPS / Kepala BLU) + LAPORAN TERBARU ═══ */}
            <section
              className={`grid grid-cols-1 gap-4 ${
                canViewLaporanPerLokasi ? "lg:grid-cols-2" : ""
              }`}
            >

              {/* Laporan Berdasarkan Lokasi Top 5 / Semua (khusus WR II, Kepala BPS, dan Kepala BLU) */}
              {canViewLaporanPerLokasi && (
              <div className="bg-white rounded-2xl border border-slate-200/80 shadow-2xs hover:shadow-sm transition-all duration-300 p-5 flex flex-col justify-between">
                <div>
                  <div className="flex items-center justify-between mb-4 pb-3 border-b border-gray-100">
                    <div>
                      <h2 className="text-sm font-bold text-gray-900">Laporan per Lokasi</h2>
                      <p className="text-[10px] text-gray-400 mt-0.5">
                        {showAllLokasi ? `Semua ${d.top_lokasi.length} lokasi laporan` : "Top 5 lokasi terbanyak"}
                      </p>
                    </div>
                    <span className="text-[10px] font-bold text-orange-700 bg-orange-50 border border-orange-100 px-2.5 py-1 rounded-lg">
                      {showAllLokasi ? `Semua (${d.top_lokasi.length})` : "Top 5"}
                    </span>
                  </div>
                  <div className={`overflow-x-auto ${showAllLokasi ? "max-h-80 overflow-y-auto pr-1" : ""}`}>
                    <table className="w-full text-xs">
                      <thead>
                        <tr className="border-b border-gray-100">
                          <th className="text-left py-2 pr-2 text-[10px] font-bold text-gray-400 uppercase tracking-wide">Lokasi</th>
                          <th className="text-right py-2 px-2 text-[10px] font-bold text-gray-400 uppercase tracking-wide">Jumlah</th>
                          <th className="text-right py-2 text-[10px] font-bold text-gray-400 uppercase tracking-wide">%</th>
                        </tr>
                      </thead>
                      <tbody>
                        {d.top_lokasi.length === 0 ? (
                          <tr>
                            <td colSpan={3} className="py-6 text-center text-xs text-gray-400">Belum ada data lokasi</td>
                          </tr>
                        ) : (showAllLokasi ? d.top_lokasi : d.top_lokasi.slice(0, 5)).map((lok, idx) => {
                          const p = pct(lok.jumlah, d.total_laporan);
                          const colors = ["#f97316","#3b82f6","#8b5cf6","#10b981","#eab308","#06b6d4","#ec4899","#6366f1","#14b8a6","#f43f5e"];
                          const badgeColor = colors[idx % colors.length];
                          return (
                            <tr key={lok.nama} className="group border-b border-gray-50 last:border-0 hover:bg-gray-50/70 transition-colors rounded-lg">
                              <td className="py-3 pr-2">
                                <div className="flex items-center gap-2.5">
                                  <span className="w-6 h-6 rounded-lg flex items-center justify-center text-[10px] font-black text-white shrink-0"
                                    style={{ background: badgeColor }}>
                                    {idx + 1}
                                  </span>
                                  <span className="font-semibold text-gray-700 text-[11px] group-hover:text-gray-900 transition-colors">{lok.nama}</span>
                                </div>
                              </td>
                              <td className="py-3 px-2 text-right font-black text-gray-900 text-sm tabular-nums">{lok.jumlah}</td>
                              <td className="py-3 text-right">
                                <span className="text-[11px] font-bold px-2 py-0.5 rounded-full"
                                  style={{ color: badgeColor, background: badgeColor + "18" }}>
                                  {p}%
                                </span>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setShowAllLokasi((prev) => !prev)}
                  className="mt-4 w-full py-2 flex items-center justify-center gap-1.5 text-[11px] font-bold text-[#7A0C0C] bg-red-50 hover:bg-red-100 border border-red-100 rounded-xl transition-colors cursor-pointer"
                >
                  {showAllLokasi ? (
                    <>
                      <span>Tampilkan Lebih Sedikit</span>
                      <ChevronUp className="w-3.5 h-3.5" />
                    </>
                  ) : (
                    <>
                      <span>Lihat Selengkapnya</span>
                      <ChevronDown className="w-3.5 h-3.5" />
                    </>
                  )}
                </button>
              </div>
              )}

              {/* Laporan Rekap / Terbaru */}
              <div className="bg-white rounded-2xl border border-slate-200/80 shadow-2xs hover:shadow-sm transition-all duration-300 p-5 flex flex-col justify-between">
                <div>
                  <div className="flex items-center justify-between mb-4 pb-3 border-b border-gray-100">
                    <div>
                      <h2 className="text-sm font-bold text-gray-900">Laporan Rekap</h2>
                      <p className="text-[10px] text-gray-400 mt-0.5">
                        {showAllLaporan
                          ? `Menampilkan seluruh ${laporanTerbaru.length} laporan pada periode ini`
                          : "5 aktivitas laporan terkini"}
                      </p>
                    </div>
                    <span className="text-[10px] font-bold text-purple-700 bg-purple-50 border border-purple-100 px-2.5 py-1 rounded-lg">
                      {showAllLaporan ? `Semua (${laporanTerbaru.length})` : "5 Terakhir"}
                    </span>
                  </div>
                  <div className={`space-y-2 ${showAllLaporan ? "max-h-[380px] overflow-y-auto pr-1" : ""}`}>
                    {laporanTerbaru.length === 0 ? (
                      <p className="text-xs text-gray-400 text-center py-6">Belum ada laporan pada periode ini</p>
                    ) : (
                      (showAllLaporan ? laporanTerbaru : laporanTerbaru.slice(0, 5)).map((lap, i) => {
                        const isExpanded = expandedReportId === lap.id_laporan;
                        return (
                          <div
                            key={lap.id_laporan}
                            onClick={() => setExpandedReportId(isExpanded ? null : lap.id_laporan)}
                            className="p-2.5 rounded-xl border border-gray-100 hover:border-gray-200 hover:bg-gray-50/70 transition-all cursor-pointer group"
                            style={{ borderLeft: `3px solid ${i === 0 && !showAllLaporan ? "#7A0C0C" : "#cbd5e1"}` }}
                          >
                            <div className="flex items-start gap-3">
                              <KategoriIcon kategori={lap.kategori_laporan} />
                              <div className="flex-1 min-w-0">
                                <div className="flex items-center justify-between gap-2">
                                  <p className="text-[11px] font-bold text-gray-900 truncate">
                                    #{lap.id_laporan} • {lap.nim ? `NIM: ${lap.nim}` : "Laporan"}
                                  </p>
                                  <StatusBadge status={lap.status_terkini} />
                                </div>
                                <p className={`text-[11px] text-gray-700 mt-1 ${isExpanded ? "whitespace-pre-wrap leading-relaxed" : "line-clamp-2"}`}>
                                  {lap.deskripsi}
                                </p>
                                <div className="flex items-center justify-between mt-1 text-[10px] text-gray-400">
                                  <span className="truncate">
                                    {lap.lokasi_kampus ? `${lap.lokasi_kampus} • ` : ""}
                                    {lap.lokasi}
                                  </span>
                                  <span className="tabular-nums shrink-0 ml-2">{fmtDate(lap.tanggal_buat)}</span>
                                </div>

                                {/* Tombol Lihat Selengkapnya pada Item Laporan */}
                                <div className="mt-2 flex justify-end">
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setExpandedReportId(isExpanded ? null : lap.id_laporan);
                                    }}
                                    className="inline-flex items-center gap-1 text-[11px] font-bold text-[#7A0C0C] hover:text-[#9A1010] transition-colors cursor-pointer"
                                  >
                                    <span>{isExpanded ? "Tutup Detail" : "Lihat Selengkapnya"}</span>
                                    {isExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                                  </button>
                                </div>
                              </div>
                            </div>

                            {/* Dropdown Detail Laporan */}
                            {isExpanded && (
                              <div
                                onClick={(e) => e.stopPropagation()}
                                className="mt-3 pt-2.5 border-t border-gray-100 grid grid-cols-2 gap-2 text-[10px] bg-gray-50/90 -mx-1 p-2 rounded-lg"
                              >
                                <div>
                                  <span className="text-gray-400 font-medium">Kategori:</span>
                                  <p className="font-semibold text-gray-800">{lap.kategori_laporan}</p>
                                </div>
                                <div>
                                  <span className="text-gray-400 font-medium">Kampus:</span>
                                  <p className="font-semibold text-gray-800">{lap.lokasi_kampus || "-"}</p>
                                </div>
                                <div>
                                  <span className="text-gray-400 font-medium">Tgl Kejadian:</span>
                                  <p className="font-semibold text-gray-800">{lap.tanggal_kejadian || "-"}</p>
                                </div>
                                <div>
                                  <span className="text-gray-400 font-medium">Lokasi Rinci:</span>
                                  <p className="font-semibold text-gray-800 truncate" title={lap.lokasi}>{lap.lokasi}</p>
                                </div>
                              </div>
                            )}
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => setShowAllLaporan((prev) => !prev)}
                  className="mt-4 w-full py-2 flex items-center justify-center gap-1.5 text-[11px] font-bold text-[#7A0C0C] bg-red-50 hover:bg-red-100 border border-red-100 rounded-xl transition-colors cursor-pointer"
                >
                  {showAllLaporan ? (
                    <>
                      <span>Tampilkan Lebih Sedikit</span>
                      <ChevronUp className="w-3.5 h-3.5" />
                    </>
                  ) : (
                    <>
                      <span>Lihat Selengkapnya</span>
                      <ChevronDown className="w-3.5 h-3.5" />
                    </>
                  )}
                </button>
              </div>

            </section>
          </>
        )}
      </main>

      <footer className="border-t border-gray-200 bg-white py-4 text-center">
        <p className="text-xs text-gray-400">
          © {new Date().getFullYear()} Lapor Sadhar — Universitas Sanata Dharma. Semua data bersumber dari sistem.
        </p>
      </footer>
    </div>
  );
}
