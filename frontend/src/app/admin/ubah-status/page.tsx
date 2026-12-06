"use client";

import {
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Calendar,
  Check,
  CheckCircle2,
  Clock,
  FileText,
  History,
  Image as ImageIcon,
  Layers,
  Loader2,
  Lock,
  MapPin,
  MessageSquare,
  RefreshCw,
  Save,
  Trash2,
  User,
  X,
  ZoomIn,
} from "lucide-react";
import {
  DeleteRejectedReportModal,
  type DeleteRejectedReportTarget,
} from "@/components/DeleteRejectedReportModal";
import ImagePreviewModal from "@/components/ImagePreviewModal";
import { NetworkErrorAlert } from "@/components/NetworkErrorAlert";
import TransferReportSection from "@/components/TransferReportSection";
import { adminLaporanApi } from "@/lib/api";
import {
  loadSeenReportIds,
  mergeSeenReportIds,
  persistSeenReportId,
  resolveAdminSeenKey,
} from "@/lib/adminSeenReports";
import { formatUserFriendlyError } from "@/lib/networkError";
import { getCurrentAuthUser } from "@/lib/auth";
import {
  canAdminManageLaporan,
  getTransferTarget,
  isReadOnlyAdmin,
  resolveAdminUnit,
} from "@/lib/admin-positions";
import { isActiveLaporanStatus } from "@/lib/laporanStatus";
import {
  getFotoList,
  getFotoUrl,
  getThumbnailFotoUrl,
} from "@/lib/laporanPhoto";
import { getReporterIdentityLabel } from "@/lib/reporterIdentity";

type StatusValue =
  | "Terkirim"
  | "Sedang Diverifikasi"
  | "Terverifikasi"
  | "Proses"
  | "Selesai"
  | "Ditolak";

type RiwayatStatus = {
  id_status?: number;
  status_laporan?: string;
  status?: string;
  tanggal_merubah?: string;
  tanggal?: string;
  keterangan?: string;
  pesan?: string;
};

type Laporan = {
  id_laporan: number;
  nim?: string;
  nama_pelapor?: string;
  kategori_laporan?: string;
  deskripsi?: string;
  tanggal_kejadian?: string;
  tanggal_buat?: string;
  tanggal_rubah?: string;
  lokasi?: string;
  lokasi_kampus?: string;
  foto?: string | string[] | null;
  pesan_tanggapan?: string | null;
  status_terkini?: string;
  status_laporan?: string;
  riwayat_status?: RiwayatStatus[];
  group_id?: number | null;
  group_member_count?: number;
  group_unique_reporters?: number;
  group_primary_laporan_id?: number | null;
  is_group_escalated?: boolean;
};

type SuccessModalState = {
  title: string;
  description: string;
};

const STATUS_LIST: StatusValue[] = [
  "Terkirim",
  "Sedang Diverifikasi",
  "Terverifikasi",
  "Proses",
  "Selesai",
  "Ditolak",
];

const STATUS_LABEL: Record<StatusValue, string> = {
  Terkirim: "Terkirim",
  "Sedang Diverifikasi": "Diverifikasi",
  Terverifikasi: "Terverifikasi",
  Proses: "Diproses",
  Selesai: "Selesai",
  Ditolak: "Ditolak",
};

const BULAN_LIST = [
  { value: "1", label: "Januari" },
  { value: "2", label: "Februari" },
  { value: "3", label: "Maret" },
  { value: "4", label: "April" },
  { value: "5", label: "Mei" },
  { value: "6", label: "Juni" },
  { value: "7", label: "Juli" },
  { value: "8", label: "Agustus" },
  { value: "9", label: "September" },
  { value: "10", label: "Oktober" },
  { value: "11", label: "November" },
  { value: "12", label: "Desember" },
];

function getTanggalLaporan(value?: string): Date | null {
  if (!value) return null;

  const teks = value.trim();
  if (!teks) return null;

  const tanggalISO = teks.match(
    /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T\s].*)?$/
  );

  if (tanggalISO) {
    const tahun = Number(tanggalISO[1]);
    const bulan = Number(tanggalISO[2]);
    const hari = Number(tanggalISO[3]);

    const tanggal = new Date(tahun, bulan - 1, hari);

    if (
      tanggal.getFullYear() !== tahun ||
      tanggal.getMonth() !== bulan - 1 ||
      tanggal.getDate() !== hari
    ) {
      return null;
    }

    return tanggal;
  }

  const tanggal = new Date(teks);
  return Number.isNaN(tanggal.getTime()) ? null : tanggal;
}

function normalizeStatus(value?: string): StatusValue {
  const status = (value ?? "Terkirim").trim().toLowerCase();

  if (status === "sedang diverifikasi" || status === "diverifikasi")
    return "Sedang Diverifikasi";
  if (status === "terverifikasi") return "Terverifikasi";
  if (status === "proses" || status === "diproses") return "Proses";
  if (status === "selesai") return "Selesai";
  if (status === "ditolak") return "Ditolak";

  return "Terkirim";
}

function formatTanggal(value?: string) {
  if (!value) return "-";

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;

  return date.toLocaleDateString("id-ID", {
    dateStyle: "medium",
  });
}

function formatTanggalWaktu(value?: string) {
  if (!value) return "-";

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;

  return date.toLocaleString("id-ID", {
    dateStyle: "medium",
    timeStyle: "short",
  });
}

function getStatusBadgeStyle(status: StatusValue): {
  badge: string;
  dot: string;
} {
  switch (status) {
    case "Terkirim":
      return {
        badge: "bg-blue-50 text-blue-700 border-blue-200/80",
        dot: "bg-blue-600",
      };
    case "Sedang Diverifikasi":
      return {
        badge: "bg-amber-50 text-amber-700 border-amber-200/80",
        dot: "bg-amber-500",
      };
    case "Terverifikasi":
      return {
        badge: "bg-indigo-50 text-indigo-700 border-indigo-200/80",
        dot: "bg-indigo-600",
      };
    case "Proses":
      return {
        badge: "bg-amber-50 text-[#7A0C0C] border-[#7A0C0C]/20",
        dot: "bg-[#7A0C0C]",
      };
    case "Selesai":
      return {
        badge: "bg-emerald-50 text-emerald-700 border-emerald-200/80",
        dot: "bg-emerald-600",
      };
    case "Ditolak":
      return {
        badge: "bg-red-50 text-red-700 border-red-200/80",
        dot: "bg-red-600",
      };
  }
}

function getAllowedStatuses(current: StatusValue): StatusValue[] {
  if (current === "Selesai" || current === "Ditolak") {
    return [current];
  }

  const nextStatus: Partial<Record<StatusValue, StatusValue>> = {
    Terkirim: "Sedang Diverifikasi",
    "Sedang Diverifikasi": "Terverifikasi",
    Terverifikasi: "Proses",
    Proses: "Selesai",
  };

  const allowed: StatusValue[] = [current];

  if (nextStatus[current]) {
    allowed.push(nextStatus[current]!);
  }

  allowed.push("Ditolak");
  return allowed;
}

function getRiwayatStatus(item: RiwayatStatus): string {
  return item.status_laporan ?? item.status ?? "Terkirim";
}

function getRiwayatTanggal(item: RiwayatStatus): string {
  return item.tanggal_merubah ?? item.tanggal ?? "";
}

function getStatusUpdateErrorMessage(err: unknown): string {
  return formatUserFriendlyError(
    err,
    "submit",
    "Gagal menyimpan pembaruan. Silakan coba kembali."
  );
}

function formatReportCode(id?: number | null): string {
  if (!id) return "000";
  return String(id).padStart(3, "0");
}

function UbahStatusLaporanContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [isRestrictedRole] = useState(() =>
    isReadOnlyAdmin(getCurrentAuthUser("admin"))
  );
  const rawIdParam = searchParams.get("id");
  const requestedReportId = useMemo(() => {
    if (!rawIdParam) return null;
    const parsed = Number(rawIdParam);
    return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
  }, [rawIdParam]);
  const isDirectReportMode = requestedReportId !== null;

  const [laporan, setLaporan] = useState<Laporan[]>([]);
  const [laporanTerpilih, setLaporanTerpilih] = useState<Laporan | null>(null);
  const [activePhotoIndex, setActivePhotoIndex] = useState<number | null>(null);
  const [deletedReportId, setDeletedReportId] = useState<number | null>(null);
  const [loadedRequestedReportId, setLoadedRequestedReportId] = useState<
    number | null
  >(null);

  useEffect(() => {
    if (isRestrictedRole) {
      router.replace("/admin/prioritas");
    }
  }, [isRestrictedRole, router]);

  const [authUser] = useState(() => getCurrentAuthUser("admin"));
  const [adminRole] = useState(
    () => authUser?.jabatan_label || authUser?.jabatan || "Administrator"
  );
  const adminSeenKey = useMemo(() => resolveAdminSeenKey(authUser), [authUser]);
  const [seenReportIds, setSeenReportIds] = useState<Set<number>>(
    () => new Set()
  );

  const [pencarian, setPencarian] = useState("");
  const [filterStatus, setFilterStatus] = useState("Semua");
  const [filterBaca, setFilterBaca] = useState<
    "Semua" | "Sudah Dibaca" | "Belum Dibaca"
  >("Semua");
  const [filterBulan, setFilterBulan] = useState("Semua");
  const [filterTahun, setFilterTahun] = useState("Semua");

  const [statusBaru, setStatusBaru] = useState<StatusValue>("Terkirim");
  const [pesanTanggapan, setPesanTanggapan] = useState("");

  const [loading, setLoading] = useState(true);
  const [menyimpan, setMenyimpan] = useState(false);
  const [error, setError] = useState("");
  const [sukses, setSukses] = useState("");
  const [isConfirmModalOpen, setIsConfirmModalOpen] = useState(false);
  const [successModal, setSuccessModal] = useState<SuccessModalState | null>(
    null
  );
  const [deleteTarget, setDeleteTarget] =
    useState<DeleteRejectedReportTarget | null>(null);

  const errorBannerRef = useRef<HTMLDivElement | null>(null);
  const redirectTimerRef = useRef<number | null>(null);
  const hasRedirectedRef = useRef(false);

  const navigateToDashboard = useCallback(() => {
    if (hasRedirectedRef.current) return;
    hasRedirectedRef.current = true;
    if (redirectTimerRef.current !== null) {
      window.clearTimeout(redirectTimerRef.current);
      redirectTimerRef.current = null;
    }
    router.push("/admin/dashboard");
  }, [router]);

  useEffect(() => {
    return () => {
      if (redirectTimerRef.current !== null) {
        window.clearTimeout(redirectTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!isConfirmModalOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !menyimpan) {
        setIsConfirmModalOpen(false);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isConfirmModalOpen, menyimpan]);

  useEffect(() => {
    let aktif = true;
    Promise.resolve().then(() => {
      if (aktif) {
        setSeenReportIds(loadSeenReportIds(adminSeenKey));
      }
    });

    adminLaporanApi
      .getSeenReportIds()
      .then((serverIds) => {
        if (aktif && serverIds.length > 0) {
          setSeenReportIds((prev) =>
            mergeSeenReportIds(adminSeenKey, serverIds, prev)
          );
        }
      })
      .catch(() => {
        // Cache lokal tetap digunakan saat server tidak dapat dijangkau.
      });

    return () => {
      aktif = false;
    };
  }, [adminSeenKey]);

  const tandaiLaporanDibaca = useCallback(
    (reportId: number) => {
      setSeenReportIds((prev) =>
        persistSeenReportId(adminSeenKey, reportId, prev)
      );
      void adminLaporanApi.markReportSeen(reportId).catch(() => {});
    },
    [adminSeenKey]
  );

  const checkCanEditStatus = useCallback(
    (item: Laporan): boolean => canAdminManageLaporan(authUser, item),
    [authUser]
  );

  const muatLaporan = useCallback(async () => {
    setLoading(true);
    setError("");

    try {
      if (requestedReportId !== null) {
        try {
          const detail = await adminLaporanApi.getById(requestedReportId);
          if (!detail) {
            setLaporanTerpilih(null);
            setError(
              `Laporan #${requestedReportId} tidak ditemukan atau berada di luar cakupan wilayah kelola Anda.`
            );
            return;
          }

          const normalized: Laporan = {
            ...(detail as unknown as Laporan),
            status_terkini: normalizeStatus(
              detail.status_terkini ?? (detail as unknown as Laporan).status_laporan
            ),
            riwayat_status: Array.isArray((detail as unknown as Laporan).riwayat_status)
              ? ((detail as unknown as Laporan).riwayat_status ?? [])
              : [],
          };

          setLaporan([normalized]);
          setLaporanTerpilih(normalized);
          setStatusBaru(
            normalizeStatus(normalized.status_terkini ?? normalized.status_laporan)
          );
          setPesanTanggapan(normalized.pesan_tanggapan ?? "");
          tandaiLaporanDibaca(normalized.id_laporan);
          return;
        } catch (err) {
          const status = (err as Error & { status?: number })?.status;
          if (status === 403 || status === 404) {
            setLaporanTerpilih(null);
            setError(
              `Laporan #${requestedReportId} tidak ditemukan atau berada di luar cakupan wilayah kelola Anda.`
            );
            return;
          }
          throw err;
        }
      }

      const response = await adminLaporanApi.getAll({ include_foto: false });

      const data = Array.isArray(response)
        ? response
        : Array.isArray(response?.data)
          ? response.data
          : Array.isArray(response?.laporan)
            ? response.laporan
            : [];

      const daftar: Laporan[] = data.map((item: Laporan) => ({
        ...item,
        status_terkini: normalizeStatus(
          item.status_terkini ?? item.status_laporan
        ),
        riwayat_status: Array.isArray(item.riwayat_status)
          ? item.riwayat_status
          : [],
      }));

      setLaporan(daftar);

      let nextSelected: Laporan | null = null;
      setLaporanTerpilih((sebelumnya) => {
        if (!sebelumnya) return null;

        nextSelected =
          daftar.find((item) => item.id_laporan === sebelumnya.id_laporan) ??
          null;
        return nextSelected;
      });

      if (nextSelected) {
        setStatusBaru(
          normalizeStatus(
            (nextSelected as Laporan).status_terkini ??
              (nextSelected as Laporan).status_laporan
          )
        );
        setPesanTanggapan((nextSelected as Laporan).pesan_tanggapan ?? "");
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
      setLoading(false);
    }
  }, [requestedReportId, tandaiLaporanDibaca]);

  useEffect(() => {
    if (isRestrictedRole) return;
    let aktif = true;

    const ambilData = async () => {
      setError("");

      try {
        if (requestedReportId !== null) {
          try {
            const detail = await adminLaporanApi.getById(requestedReportId);
            if (!aktif) return;

            if (!detail) {
              setLaporanTerpilih(null);
              setError(
                `Laporan #${requestedReportId} tidak ditemukan atau berada di luar cakupan wilayah kelola Anda.`
              );
              return;
            }

            const normalized: Laporan = {
              ...(detail as unknown as Laporan),
              status_terkini: normalizeStatus(
                detail.status_terkini ?? (detail as unknown as Laporan).status_laporan
              ),
              riwayat_status: Array.isArray((detail as unknown as Laporan).riwayat_status)
                ? ((detail as unknown as Laporan).riwayat_status ?? [])
                : [],
            };

            setLaporan([normalized]);
            setLaporanTerpilih(normalized);
            setStatusBaru(
              normalizeStatus(normalized.status_terkini ?? normalized.status_laporan)
            );
            setPesanTanggapan(normalized.pesan_tanggapan ?? "");
            tandaiLaporanDibaca(normalized.id_laporan);
            return;
          } catch (err) {
            if (!aktif) return;
            const status = (err as Error & { status?: number })?.status;
            if (status === 403 || status === 404) {
              setLaporanTerpilih(null);
              setError(
                `Laporan #${requestedReportId} tidak ditemukan atau berada di luar cakupan wilayah kelola Anda.`
              );
              return;
            }
            throw err;
          }
        }

        const response = await adminLaporanApi.getAll({ include_foto: false });

        const data = Array.isArray(response)
          ? response
          : Array.isArray(response?.data)
            ? response.data
            : Array.isArray(response?.laporan)
              ? response.laporan
              : [];

        if (!aktif) return;

        const daftar: Laporan[] = data.map((item: Laporan) => ({
          ...item,
          status_terkini: normalizeStatus(
            item.status_terkini ?? item.status_laporan
          ),
          riwayat_status: Array.isArray(item.riwayat_status)
            ? item.riwayat_status
            : [],
        }));

        setLaporan(daftar);

        setLaporanTerpilih((sebelumnya) => {
          if (!sebelumnya) return null;

          return (
            daftar.find(
              (item) => item.id_laporan === sebelumnya.id_laporan
            ) ?? null
          );
        });
      } catch (err) {
        if (!aktif) return;

        setError(
          formatUserFriendlyError(
            err,
            "load",
            "Gagal memuat data laporan. Silakan coba lagi."
          )
        );
      } finally {
        if (aktif) {
          setLoading(false);
          if (requestedReportId !== null) {
            setLoadedRequestedReportId(requestedReportId);
          }
        }
      }
    };

    void ambilData();

    const handleNotificationRefresh = (event: Event) => {
      const custom = event as CustomEvent<{ idLaporan?: number }>;
      if (
        requestedReportId !== null &&
        custom.detail?.idLaporan === requestedReportId
      ) {
        void muatLaporan();
      }
    };
    window.addEventListener(
      "lapor-sadhar:open-report",
      handleNotificationRefresh
    );

    return () => {
      aktif = false;
      window.removeEventListener(
        "lapor-sadhar:open-report",
        handleNotificationRefresh
      );
    };
  }, [
    isRestrictedRole,
    requestedReportId,
    muatLaporan,
    tandaiLaporanDibaca,
  ]);

  const daftarTahun = useMemo(() => {
    const tahunLaporan = laporan
      .map((item) => getTanggalLaporan(item.tanggal_buat))
      .filter((tanggal): tanggal is Date => tanggal !== null)
      .map((tanggal) => tanggal.getFullYear());

    return Array.from(
      new Set([...tahunLaporan, new Date().getFullYear()])
    ).sort((a, b) => b - a);
  }, [laporan]);

  const laporanTerwakilkan = useMemo(() => {
    const seenGroups = new Set<number>();
    const groupedBuckets = new Map<number, Laporan[]>();

    for (const item of laporan) {
      if (item.group_id && item.group_id > 0) {
        const list = groupedBuckets.get(item.group_id) ?? [];
        list.push(item);
        groupedBuckets.set(item.group_id, list);
      }
    }

    const result: Laporan[] = [];
    for (const item of laporan) {
      if (!item.group_id || item.group_id <= 0) {
        result.push(item);
        continue;
      }

      if (seenGroups.has(item.group_id)) {
        continue;
      }

      const members = groupedBuckets.get(item.group_id) ?? [item];
      const primary =
        members.find(
          (m) =>
            m.group_primary_laporan_id != null &&
            m.id_laporan === m.group_primary_laporan_id
        ) ??
        [...members].sort((a, b) => a.id_laporan - b.id_laporan)[0];

      seenGroups.add(item.group_id);
      result.push(primary);
    }

    return result;
  }, [laporan]);

  const laporanTersaring = useMemo(() => {
    const keyword = pencarian.trim().toLowerCase();

    return laporanTerwakilkan.filter((item) => {
      const status = normalizeStatus(
        item.status_terkini ?? item.status_laporan
      );

      const cocokStatus =
        filterStatus === "Semua" ||
        status === normalizeStatus(filterStatus);

      const isUnread =
        status === "Terkirim" && !seenReportIds.has(item.id_laporan);
      const cocokBaca =
        filterBaca === "Semua" ||
        (filterBaca === "Belum Dibaca" ? isUnread : !isUnread);

      const tanggalLaporan = getTanggalLaporan(item.tanggal_buat);

      const cocokBulan =
        filterBulan === "Semua" ||
        (tanggalLaporan !== null &&
          tanggalLaporan.getMonth() + 1 === Number(filterBulan));

      const cocokTahun =
        filterTahun === "Semua" ||
        (tanggalLaporan !== null &&
          tanggalLaporan.getFullYear() === Number(filterTahun));

      const teks = [
        item.id_laporan,
        item.nim,
        item.nama_pelapor,
        item.kategori_laporan,
        item.lokasi,
        item.deskripsi,
      ]
        .join(" ")
        .toLowerCase();

      const cocokPencarian = !keyword || teks.includes(keyword);

      return (
        cocokStatus &&
        cocokBaca &&
        cocokBulan &&
        cocokTahun &&
        cocokPencarian
      );
    });
  }, [
    laporanTerwakilkan,
    pencarian,
    filterStatus,
    filterBaca,
    filterBulan,
    filterTahun,
    seenReportIds,
  ]);

  const statistik = useMemo(() => {
    const jumlahStatus = (status: StatusValue) =>
      laporan.filter(
        (item) =>
          normalizeStatus(item.status_terkini ?? item.status_laporan) === status
      ).length;
    const jumlahSudahTerverifikasi = laporan.filter((item) =>
      ["Terverifikasi", "Proses", "Selesai"].includes(
        normalizeStatus(item.status_terkini ?? item.status_laporan)
      )
    ).length;

    return {
      total: laporan.length,
      terkirim: jumlahStatus("Terkirim"),
      terverifikasi: jumlahSudahTerverifikasi,
      proses: jumlahStatus("Proses"),
      selesai: jumlahStatus("Selesai"),
      ditolak: jumlahStatus("Ditolak"),
    };
  }, [laporan]);

  const statusSekarang = normalizeStatus(
    laporanTerpilih?.status_terkini ?? laporanTerpilih?.status_laporan
  );

  const pilihanStatus = getAllowedStatuses(statusSekarang);
  const canEditTerpilih = laporanTerpilih
    ? checkCanEditStatus(laporanTerpilih)
    : false;

  const adminUnit = useMemo(() => resolveAdminUnit(authUser), [authUser]);
  const transferTarget = useMemo(
    () => (adminUnit ? getTransferTarget(adminUnit) : null),
    [adminUnit]
  );
  const canTransferTerpilih = Boolean(
    !isRestrictedRole &&
      canEditTerpilih &&
      transferTarget &&
      laporanTerpilih &&
      isActiveLaporanStatus(statusSekarang)
  );

  const adaPerubahanForm = Boolean(
    laporanTerpilih &&
      (statusBaru !== statusSekarang ||
        pesanTanggapan.trim() !==
          (laporanTerpilih.pesan_tanggapan ?? "").trim())
  );

  const scrollErrorIntoView = () => {
    window.requestAnimationFrame(() => {
      errorBannerRef.current?.scrollIntoView({
        behavior: "smooth",
        block: "nearest",
      });
    });
  };

  function validasiPerubahanStatus(): string | null {
    if (!laporanTerpilih) {
      return "Pilih laporan terlebih dahulu.";
    }

    if (!checkCanEditStatus(laporanTerpilih)) {
      return "Anda tidak memiliki hak akses untuk mengubah status laporan ini.";
    }

    if (statusSekarang === "Ditolak") {
      return "Laporan yang berstatus Ditolak tidak dapat ditindaklanjuti atau diubah statusnya lagi.";
    }

    if (statusBaru === "Ditolak" && !pesanTanggapan.trim()) {
      return "Isi alasan penolakan sebelum menyimpan status Ditolak.";
    }

    if (
      statusBaru !== statusSekarang &&
      !pilihanStatus.includes(statusBaru)
    ) {
      return "Perubahan status tidak sesuai urutan yang diperbolehkan.";
    }

    if (!adaPerubahanForm) {
      return "Belum ada perubahan status atau catatan tindak lanjut.";
    }

    return null;
  }

  function handleMintaKonfirmasiSimpan() {
    if (menyimpan) return;
    setError("");
    setSukses("");

    const validationError = validasiPerubahanStatus();
    if (validationError) {
      setError(validationError);
      scrollErrorIntoView();
      return;
    }

    setIsConfirmModalOpen(true);
  }

  async function eksekusiSimpanStatus() {
    if (menyimpan || !laporanTerpilih) return;

    const validationError = validasiPerubahanStatus();
    if (validationError) {
      setIsConfirmModalOpen(false);
      setError(validationError);
      scrollErrorIntoView();
      return;
    }

    setMenyimpan(true);
    setError("");
    setSukses("");

    try {
      const response = await adminLaporanApi.updateStatus(
        laporanTerpilih.id_laporan,
        statusBaru,
        pesanTanggapan.trim()
      );

      setIsConfirmModalOpen(false);
      hasRedirectedRef.current = false;

      const reportCode = formatReportCode(laporanTerpilih.id_laporan);
      const serverMsg =
        response && typeof response.message === "string" && response.message.trim()
          ? response.message.trim()
          : `Status laporan #${reportCode} kini diperbarui menjadi ${STATUS_LABEL[statusBaru]}.`;

      setSuccessModal({
        title: "Status laporan berhasil diperbarui!",
        description: serverMsg,
      });

      redirectTimerRef.current = window.setTimeout(() => {
        navigateToDashboard();
      }, 1600);
    } catch (err) {
      setIsConfirmModalOpen(false);
      setError(getStatusUpdateErrorMessage(err));
      scrollErrorIntoView();
    } finally {
      setMenyimpan(false);
    }
  }

  function resetFilter() {
    setPencarian("");
    setFilterStatus("Semua");
    setFilterBaca("Semua");
    setFilterBulan("Semua");
    setFilterTahun("Semua");
  }

  const fotoList = getFotoList(laporanTerpilih?.foto);

  const sortedRiwayatStatus = useMemo(() => {
    return [...(laporanTerpilih?.riwayat_status ?? [])].sort((a, b) => {
      const tanggalA = new Date(getRiwayatTanggal(a) || 0).getTime();
      const tanggalB = new Date(getRiwayatTanggal(b) || 0).getTime();
      return tanggalA - tanggalB;
    });
  }, [laporanTerpilih]);

  const isDirectReportReady = Boolean(
    isDirectReportMode &&
      laporanTerpilih &&
      laporanTerpilih.id_laporan === requestedReportId
  );

  const activeStatusBadge = getStatusBadgeStyle(statusSekarang);

  const lokasiLengkap = useMemo(() => {
    if (!laporanTerpilih) return "-";
    const lokasi = (laporanTerpilih.lokasi || "").trim();
    const kampus = (laporanTerpilih.lokasi_kampus || "").trim();
    if (lokasi && kampus && !lokasi.toLowerCase().includes(kampus.toLowerCase())) {
      return `${kampus} — ${lokasi}`;
    }
    return lokasi || kampus || "Lokasi tidak dicantumkan.";
  }, [laporanTerpilih]);

  if (isRestrictedRole) {
    return null;
  }

  return (
    <div className="flex-1 w-full bg-[#F8F9FA] text-slate-800 flex flex-col font-sans antialiased">
      <main
        className={`mx-auto w-full px-4 py-5 sm:px-6 sm:py-7 lg:px-8 ${
          isDirectReportMode ? "max-w-5xl space-y-5" : "max-w-7xl space-y-6"
        }`}
      >
        {/* ════════════════════════════════════════════════════════════════
            HEADER HALAMAN (RINGKAS, TEGAS & PROPORSIONAL)
        ════════════════════════════════════════════════════════════════ */}
        {isDirectReportMode ? (
          <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between border-b border-slate-200/80 pb-4">
            <div className="min-w-0 space-y-2">
              <button
                type="button"
                onClick={() => router.push("/admin/dashboard")}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-slate-600 shadow-2xs transition hover:border-[#7A0C0C]/30 hover:text-[#7A0C0C] cursor-pointer"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                <span>Kembali ke Dashboard</span>
              </button>

              <div className="flex flex-wrap items-center gap-2.5">
                <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900">
                  Tindak Lanjut Laporan #{formatReportCode(requestedReportId)}
                </h1>
                {isDirectReportReady && (
                  <span
                    className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold ${activeStatusBadge.badge}`}
                  >
                    <span
                      className={`h-1.5 w-1.5 rounded-full ${activeStatusBadge.dot}`}
                    />
                    {STATUS_LABEL[statusSekarang]}
                  </span>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => void muatLaporan()}
                disabled={loading}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-600 shadow-2xs transition hover:bg-slate-50 hover:text-slate-900 disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 text-slate-400 ${loading ? "animate-spin" : ""}`}
                />
                <span>{loading ? "Memuat..." : "Muat Ulang"}</span>
              </button>
            </div>
          </header>
        ) : (
          <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between border-b border-slate-200/80 pb-4">
            <div className="space-y-2">
              <button
                type="button"
                onClick={() => router.push("/admin/dashboard")}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-slate-600 shadow-2xs transition hover:border-[#7A0C0C]/30 hover:text-[#7A0C0C] cursor-pointer"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                <span>Kembali ke Dashboard</span>
              </button>
              <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900">
                Semua Daftar Laporan
              </h1>
            </div>

            <button
              type="button"
              onClick={() => void muatLaporan()}
              disabled={loading}
              className="inline-flex items-center gap-1.5 self-start sm:self-auto rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-600 shadow-2xs transition hover:bg-slate-50 hover:text-slate-900 disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 text-slate-400 ${loading ? "animate-spin" : ""}`}
              />
              <span>{loading ? "Memuat..." : "Muat Ulang"}</span>
            </button>
          </header>
        )}

        {/* Alert Error & Info */}
        <div ref={errorBannerRef}>
          {error && (
            <NetworkErrorAlert
              message={error}
              onRetry={() => void muatLaporan()}
              retrying={loading}
              onDismiss={() => setError("")}
            />
          )}
        </div>

        {sukses && (
          <div
            role="status"
            className="flex items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs sm:text-sm text-emerald-800"
          >
            <div className="flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
              <span className="font-medium">{sukses}</span>
            </div>
            <button
              type="button"
              onClick={() => setSukses("")}
              aria-label="Tutup pesan sukses"
              className="rounded-lg p-1 text-emerald-600 hover:bg-emerald-100 cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

        {/* ════════════════════════════════════════════════════════════════
            MODE DAFTAR SEMUA LAPORAN (/admin/ubah-status tanpa ?id=)
        ════════════════════════════════════════════════════════════════ */}
        {!isDirectReportMode && (
          <>
            <section className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
              {[
                {
                  label: "Total",
                  value: statistik.total,
                  color: "text-slate-900",
                },
                {
                  label: "Terkirim",
                  value: statistik.terkirim,
                  color: "text-blue-700",
                },
                {
                  label: "Terverifikasi",
                  value: statistik.terverifikasi,
                  color: "text-amber-700",
                },
                {
                  label: "Diproses",
                  value: statistik.proses,
                  color: "text-[#7A0C0C]",
                },
                {
                  label: "Selesai",
                  value: statistik.selesai,
                  color: "text-emerald-700",
                },
                {
                  label: "Ditolak",
                  value: statistik.ditolak,
                  color: "text-red-700",
                },
              ].map((item) => (
                <div
                  key={item.label}
                  className="rounded-xl border border-slate-200 bg-white px-4 py-3.5 text-center shadow-2xs"
                >
                  <p className="text-xs font-medium text-slate-500">
                    {item.label}
                  </p>
                  <p className={`mt-1 text-2xl font-bold ${item.color}`}>
                    {item.value}
                  </p>
                </div>
              ))}
            </section>

            <section className="space-y-5">
              <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs sm:p-5">
                <h2 className="text-sm font-bold text-slate-900">
                  Filter Laporan
                </h2>

                <div className="mt-3.5 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-6">
                  <div className="sm:col-span-2 lg:col-span-2">
                    <label
                      htmlFor="pencarianLaporan"
                      className="mb-1.5 block text-xs font-medium text-slate-700"
                    >
                      Cari Laporan
                    </label>
                    <input
                      id="pencarianLaporan"
                      type="search"
                      value={pencarian}
                      onChange={(event) => setPencarian(event.target.value)}
                      placeholder="Nama, NIM/NIP, kategori, atau lokasi"
                      aria-label="Cari laporan"
                      className="h-10 w-full rounded-xl border border-slate-200 px-3.5 text-sm outline-none transition focus:border-[#7A0C0C] focus:ring-2 focus:ring-[#7A0C0C]/15"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="filterStatus"
                      className="mb-1.5 block text-xs font-medium text-slate-700"
                    >
                      Status Laporan
                    </label>
                    <select
                      id="filterStatus"
                      value={filterStatus}
                      onChange={(event) => setFilterStatus(event.target.value)}
                      aria-label="Filter status laporan"
                      className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm outline-none focus:border-[#7A0C0C]"
                    >
                      <option value="Semua">Semua Status</option>
                      {STATUS_LIST.map((status) => (
                        <option key={status} value={status}>
                          {STATUS_LABEL[status]}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label
                      htmlFor="filterBaca"
                      className="mb-1.5 block text-xs font-medium text-slate-700"
                    >
                      Status Baca
                    </label>
                    <select
                      id="filterBaca"
                      value={filterBaca}
                      onChange={(event) =>
                        setFilterBaca(
                          event.target.value as
                            | "Semua"
                            | "Sudah Dibaca"
                            | "Belum Dibaca"
                        )
                      }
                      aria-label="Filter berdasarkan status baca laporan"
                      className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm outline-none focus:border-[#7A0C0C]"
                    >
                      <option value="Semua">Semua Laporan</option>
                      <option value="Belum Dibaca">Belum Dibaca</option>
                      <option value="Sudah Dibaca">Sudah Dibaca</option>
                    </select>
                  </div>

                  <div>
                    <label
                      htmlFor="filterBulan"
                      className="mb-1.5 block text-xs font-medium text-slate-700"
                    >
                      Periode Bulan
                    </label>
                    <select
                      id="filterBulan"
                      value={filterBulan}
                      onChange={(event) => setFilterBulan(event.target.value)}
                      aria-label="Filter periode bulan"
                      className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm outline-none focus:border-[#7A0C0C]"
                    >
                      <option value="Semua">Semua Bulan</option>
                      {BULAN_LIST.map((bulan) => (
                        <option key={bulan.value} value={bulan.value}>
                          {bulan.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label
                      htmlFor="filterTahun"
                      className="mb-1.5 block text-xs font-medium text-slate-700"
                    >
                      Periode Tahun
                    </label>
                    <select
                      id="filterTahun"
                      value={filterTahun}
                      onChange={(event) => setFilterTahun(event.target.value)}
                      aria-label="Filter periode tahun"
                      className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm outline-none focus:border-[#7A0C0C]"
                    >
                      <option value="Semua">Semua Tahun</option>
                      {daftarTahun.map((tahun) => (
                        <option key={tahun} value={String(tahun)}>
                          {tahun}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
                  <p className="text-xs text-slate-500">
                    Menampilkan{" "}
                    <span className="font-semibold text-slate-700">
                      {laporanTersaring.length}
                    </span>{" "}
                    dari {laporan.length} laporan
                  </p>

                  <button
                    type="button"
                    onClick={resetFilter}
                    className="rounded-lg px-3 py-1.5 text-xs font-semibold text-[#7A0C0C] transition hover:bg-[#7A0C0C]/10 cursor-pointer"
                  >
                    Reset Filter
                  </button>
                </div>
              </div>

              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-base font-bold text-slate-900">
                    Daftar Laporan
                  </h2>
                  <p className="text-xs text-slate-500">
                    Pilih tindak lanjuti untuk melihat detail dan mengubah
                    status.
                  </p>
                </div>
                {loading && laporan.length === 0 ? (
                  <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
                    Memuat data laporan...
                  </div>
                ) : laporanTersaring.length === 0 ? (
                  <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center">
                    <p className="font-semibold text-slate-700">
                      Tidak ada laporan
                    </p>
                    <p className="mt-1 text-sm text-slate-500">
                      Coba ubah kata kunci, status baca, status, atau periode
                      laporan.
                    </p>
                  </div>
                ) : (
                  laporanTersaring.map((item) => {
                    const status = normalizeStatus(
                      item.status_terkini ?? item.status_laporan
                    );
                    const badgeStyle = getStatusBadgeStyle(status);
                    const isUnread =
                      status === "Terkirim" &&
                      !seenReportIds.has(item.id_laporan);

                    return (
                      <article
                        key={item.id_laporan}
                        className={`rounded-2xl border p-4 shadow-2xs sm:p-5 ${
                          isUnread
                            ? "border-blue-200 bg-blue-50/35"
                            : "border-slate-200 bg-white"
                        }`}
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <p className="text-xs font-semibold text-[#7A0C0C]">
                                LAPORAN #{formatReportCode(item.id_laporan)}
                              </p>
                              {isUnread && (
                                <span
                                  title="Laporan belum dibaca"
                                  className="inline-flex items-center gap-1 rounded-full border border-blue-200 bg-blue-50 px-2 py-0.5 text-[10px] font-bold text-blue-700"
                                >
                                  <span className="relative flex h-2 w-2 shrink-0">
                                    <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-blue-400 opacity-75" />
                                    <span className="relative inline-flex h-2 w-2 rounded-full bg-blue-600" />
                                  </span>
                                  Belum Dibaca
                                </span>
                              )}
                              {(item.group_member_count ?? 1) > 1 && (
                                <span className="inline-flex items-center gap-1 rounded-full bg-red-50 px-2 py-0.5 text-[10px] font-bold text-[#7A0C0C] border border-red-200">
                                  <Layers className="w-3 h-3 shrink-0" />
                                  {item.group_member_count} Laporan Serupa
                                </span>
                              )}
                              {item.is_group_escalated && (
                                <span className="inline-flex items-center rounded-md bg-[#7A0C0C] px-1.5 py-0.5 text-[10px] font-bold text-white">
                                  Eskalasi ({item.group_unique_reporters ?? 3} Pelapor)
                                </span>
                              )}
                            </div>
                            <h3 className="mt-1 truncate font-bold text-slate-900">
                              {item.kategori_laporan || "Laporan lingkungan"}
                            </h3>
                            <p className="mt-0.5 text-xs sm:text-sm text-slate-500">
                              {item.nama_pelapor || "Nama tidak tersedia"}
                            </p>
                          </div>

                          <span
                            className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold ${badgeStyle.badge}`}
                          >
                            <span
                              className={`h-1.5 w-1.5 rounded-full ${badgeStyle.dot}`}
                            />
                            {STATUS_LABEL[status]}
                          </span>
                        </div>

                        <p className="mt-3 line-clamp-2 text-sm leading-6 text-slate-600">
                          {item.deskripsi || "Tidak ada deskripsi."}
                        </p>

                        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
                          <div className="flex flex-wrap gap-x-4 gap-y-1">
                            <span>
                              {getReporterIdentityLabel(item.nim)}:{" "}
                              {item.nim || "-"}
                            </span>
                            <span>{formatTanggal(item.tanggal_buat)}</span>
                          </div>

                          {!checkCanEditStatus(item) && (
                            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-400 bg-slate-100 px-2 py-0.5 rounded-full border border-slate-200">
                              <Lock className="w-3 h-3 shrink-0" /> Lihat Saja
                            </span>
                          )}
                        </div>

                        <div className="mt-4 flex justify-end border-t border-slate-100 pt-3">
                          <button
                            type="button"
                            onClick={() => {
                              const query = new URLSearchParams({
                                id: String(item.id_laporan),
                              });
                              router.push(
                                `/admin/ubah-status?${query.toString()}`
                              );
                            }}
                            className="inline-flex min-h-9 items-center gap-2 rounded-xl bg-[#7A0C0C] px-4 py-2 text-xs sm:text-sm font-semibold text-white shadow-2xs transition hover:bg-[#600909] cursor-pointer"
                          >
                            <span>Tindak Lanjuti</span>
                            <ArrowRight className="h-4 w-4" />
                          </button>
                        </div>
                      </article>
                    );
                  })
                )}
              </div>
            </section>
          </>
        )}

        {/* ════════════════════════════════════════════════════════════════
            MODE TINDAK LANJUT LAPORAN (/admin/ubah-status?id=...)
        ════════════════════════════════════════════════════════════════ */}
        {isDirectReportMode && (
          <div className="space-y-5">
            {!isDirectReportReady ? (
              loading || loadedRequestedReportId !== requestedReportId ? (
                <div className="flex min-h-60 flex-col items-center justify-center rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-2xs">
                  <div className="h-8 w-8 animate-spin rounded-full border-4 border-[#7A0C0C]/20 border-t-[#7A0C0C]" />
                  <p className="mt-3 text-sm font-semibold text-slate-600">
                    Memuat detail laporan #{formatReportCode(requestedReportId)}
                    ...
                  </p>
                </div>
              ) : (
                <div className="flex min-h-60 flex-col items-center justify-center rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center">
                  <h2 className="text-base font-bold text-slate-800">
                    {deletedReportId === requestedReportId
                      ? `Laporan #${formatReportCode(requestedReportId)} Telah Dihapus`
                      : `Laporan #${formatReportCode(requestedReportId)} Tidak Tersedia`}
                  </h2>
                  <p className="mt-2 max-w-md text-sm leading-6 text-slate-500">
                    {deletedReportId === requestedReportId
                      ? "Laporan berstatus Ditolak ini telah dihapus permanen dari sistem."
                      : "Laporan tidak ditemukan atau tidak berada dalam cakupan wilayah kelola Anda."}
                  </p>
                  <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
                    <button
                      type="button"
                      onClick={() => router.push("/admin/dashboard")}
                      className="rounded-xl bg-[#7A0C0C] px-4 py-2 text-xs sm:text-sm font-semibold text-white transition hover:bg-[#600909] cursor-pointer"
                    >
                      Kembali ke Dashboard
                    </button>
                  </div>
                </div>
              )
            ) : (
              laporanTerpilih && (
                <>
                  {/* ── 1. SATU CARD UTAMA DETAIL LAPORAN ── */}
                  <section
                    aria-label="Detail Informasi Laporan"
                    className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-xs"
                  >
                    {/* Info Sinkronisasi Grup Laporan Serupa (bila tergabung dalam grup) */}
                    {(laporanTerpilih.group_member_count ?? 1) > 1 && (
                      <div className="flex items-start gap-2.5 border-b border-amber-200/80 bg-amber-50/80 px-5 py-3 text-xs text-amber-900 sm:px-6">
                        <Layers className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
                        <p className="leading-relaxed">
                          Tergabung dalam grup{" "}
                          <strong>
                            {laporanTerpilih.group_member_count} laporan serupa
                          </strong>{" "}
                          ({laporanTerpilih.group_unique_reporters ?? 1} pelapor
                          berbeda). Pembaruan status dan catatan akan{" "}
                          <strong>otomatis disinkronkan</strong> ke seluruh
                          laporan dalam grup ini.
                        </p>
                      </div>
                    )}

                    {/* Grid 2 Kolom: Informasi Pelapor | Informasi Kejadian */}
                    <div className="grid grid-cols-1 divide-y divide-slate-100 bg-slate-50/45 md:grid-cols-2 md:divide-x md:divide-y-0">
                      {/* Kolom Kiri: Informasi Pelapor */}
                      <div className="p-5 sm:p-6">
                        <div className="mb-3.5 flex items-center gap-2">
                          <User className="h-3.5 w-3.5 text-[#7A0C0C]" />
                          <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                            Informasi Pelapor
                          </h2>
                        </div>

                        <dl className="space-y-3 text-sm">
                          <div className="flex flex-col gap-0.5 sm:flex-row sm:items-baseline sm:justify-between sm:gap-4">
                            <dt className="text-xs font-medium text-slate-500 shrink-0">
                              Nama Pelapor
                            </dt>
                            <dd className="font-semibold text-slate-900 sm:text-right break-words">
                              {laporanTerpilih.nama_pelapor || "-"}
                            </dd>
                          </div>

                          <div className="flex flex-col gap-0.5 border-t border-slate-200/60 pt-2.5 sm:flex-row sm:items-baseline sm:justify-between sm:gap-4">
                            <dt className="text-xs font-medium text-slate-500 shrink-0">
                              {getReporterIdentityLabel(laporanTerpilih.nim)}
                            </dt>
                            <dd className="font-mono text-xs sm:text-sm font-semibold text-slate-900 sm:text-right break-all">
                              {laporanTerpilih.nim || "-"}
                            </dd>
                          </div>

                          <div className="flex flex-col gap-0.5 border-t border-slate-200/60 pt-2.5 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
                            <dt className="text-xs font-medium text-slate-500 shrink-0">
                              Kategori Laporan
                            </dt>
                            <dd className="sm:text-right">
                              <span
                                className={`inline-flex items-center rounded-md px-2 py-0.5 text-xs font-semibold ${
                                  (laporanTerpilih.kategori_laporan || "")
                                    .toLowerCase()
                                    .includes("kebersihan")
                                    ? "bg-emerald-50 text-emerald-700 border border-emerald-200/80"
                                    : "bg-blue-50 text-blue-700 border border-blue-200/80"
                                }`}
                              >
                                {laporanTerpilih.kategori_laporan ||
                                  "Fasilitas"}
                              </span>
                            </dd>
                          </div>
                        </dl>
                      </div>

                      {/* Kolom Kanan: Informasi Kejadian */}
                      <div className="p-5 sm:p-6">
                        <div className="mb-3.5 flex items-center gap-2">
                          <Calendar className="h-3.5 w-3.5 text-[#7A0C0C]" />
                          <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                            Informasi Kejadian
                          </h2>
                        </div>

                        <dl className="space-y-3 text-sm">
                          <div className="flex flex-col gap-0.5 sm:flex-row sm:items-baseline sm:justify-between sm:gap-4">
                            <dt className="text-xs font-medium text-slate-500 shrink-0">
                              Tanggal Kejadian
                            </dt>
                            <dd className="font-semibold text-slate-900 sm:text-right">
                              {formatTanggal(laporanTerpilih.tanggal_kejadian)}
                            </dd>
                          </div>

                          <div className="flex flex-col gap-0.5 border-t border-slate-200/60 pt-2.5 sm:flex-row sm:items-baseline sm:justify-between sm:gap-4">
                            <dt className="text-xs font-medium text-slate-500 shrink-0">
                              Tanggal Laporan
                            </dt>
                            <dd className="font-semibold text-slate-900 sm:text-right">
                              {formatTanggal(laporanTerpilih.tanggal_buat)}
                            </dd>
                          </div>

                          <div className="flex flex-col gap-0.5 border-t border-slate-200/60 pt-2.5 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
                            <dt className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 shrink-0">
                              <MapPin className="h-3.5 w-3.5 text-slate-400" />
                              <span>Lokasi Kejadian</span>
                            </dt>
                            <dd className="font-semibold text-slate-900 sm:text-right break-words">
                              {lokasiLengkap}
                            </dd>
                          </div>
                        </dl>
                      </div>
                    </div>

                    {/* Deskripsi Laporan */}
                    <div className="border-t border-slate-100 p-5 sm:p-6">
                      <div className="mb-2.5 flex items-center gap-2">
                        <FileText className="h-3.5 w-3.5 text-[#7A0C0C]" />
                        <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                          Deskripsi Laporan
                        </h2>
                      </div>
                      <div className="rounded-xl border border-slate-200/70 bg-slate-50/75 px-4 py-3.5 text-sm leading-7 text-slate-700 whitespace-pre-wrap">
                        {laporanTerpilih.deskripsi || "Tidak ada deskripsi."}
                      </div>
                    </div>

                    {/* Foto Bukti */}
                    <div className="border-t border-slate-100 p-5 sm:p-6">
                      <div className="mb-3 flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <ImageIcon className="h-3.5 w-3.5 text-[#7A0C0C]" />
                          <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                            Foto Bukti
                          </h2>
                        </div>
                        {fotoList.length > 0 && (
                          <span className="text-xs font-medium text-slate-400">
                            {fotoList.length} foto • klik untuk memperbesar
                          </span>
                        )}
                      </div>

                      {fotoList.length > 0 ? (
                        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4">
                          {fotoList.map((foto, index) => (
                            <button
                              key={`${foto}-${index}`}
                              type="button"
                              onClick={() => setActivePhotoIndex(index)}
                              className="group relative aspect-[4/3] overflow-hidden rounded-xl border border-slate-200 bg-slate-100 text-left transition hover:border-[#7A0C0C]/50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#7A0C0C] cursor-pointer"
                              title={`Lihat foto bukti ${index + 1} dalam ukuran penuh`}
                            >
                              {/* eslint-disable-next-line @next/next/no-img-element */}
                              <img
                                src={getThumbnailFotoUrl(foto, 480)}
                                alt={`Bukti laporan ${index + 1}`}
                                loading="lazy"
                                decoding="async"
                                className="h-full w-full object-cover transition duration-200 group-hover:scale-105"
                                onError={(event) => {
                                  event.currentTarget.style.display = "none";
                                  const fallback =
                                    event.currentTarget.nextElementSibling;
                                  if (fallback instanceof HTMLElement)
                                    fallback.style.display = "flex";
                                }}
                              />
                              <div className="hidden h-full w-full items-center justify-center p-3 text-center text-xs font-medium text-red-700 bg-red-50/70">
                                Foto tidak dapat dimuat
                              </div>
                              <div className="pointer-events-none absolute inset-0 flex items-end justify-end bg-gradient-to-t from-slate-900/45 via-transparent to-transparent p-2 opacity-80 transition group-hover:opacity-100">
                                <span className="inline-flex items-center gap-1 rounded-md bg-slate-900/75 px-2 py-0.5 text-[10px] font-semibold text-white">
                                  <ZoomIn className="h-3 w-3" />
                                  Perbesar
                                </span>
                              </div>
                            </button>
                          ))}
                        </div>
                      ) : (
                        <p className="rounded-xl border border-dashed border-slate-200 bg-slate-50/60 px-4 py-3 text-xs text-slate-500">
                          Tidak ada foto bukti yang dilampirkan pada laporan
                          ini.
                        </p>
                      )}
                    </div>
                  </section>

                  {/* ── 2. AREA BAWAH DESKTOP: TINDAK LANJUT (KIRI) & RIWAYAT STATUS (KANAN) ── */}
                  <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 lg:items-start">
                    {/* Kolom Kiri (Utama): Section Tindak Lanjut / Ubah Status & Pindahkan Laporan */}
                    <div className="space-y-5 lg:col-span-7">
                    <section
                      aria-label="Tindak Lanjut dan Ubah Status Laporan"
                      className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-xs"
                    >
                      <div className="border-b border-slate-100 bg-slate-50/60 px-5 py-4 sm:px-6">
                        <h2 className="text-sm sm:text-base font-bold text-slate-900">
                          Tindak Lanjut &amp; Ubah Status
                        </h2>
                        <p className="mt-0.5 text-xs text-slate-500">
                          Tentukan tahapan penanganan laporan dan tuliskan
                          catatan tindak lanjut untuk pelapor.
                        </p>
                      </div>

                      {canEditTerpilih && statusSekarang === "Ditolak" ? (
                        <div className="space-y-4 p-5 sm:p-6">
                          <div className="flex items-start gap-3 rounded-xl border border-red-200 bg-red-50/80 p-4 text-xs sm:text-sm text-red-800">
                            <Lock className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
                            <div className="space-y-1">
                              <p className="font-semibold text-red-900">
                                Laporan Berstatus Ditolak
                              </p>
                              <p className="leading-relaxed text-red-700">
                                Status laporan yang ditolak bersifat final dan
                                tidak dapat diubah lagi. Jika diperlukan, Anda
                                dapat menghapus laporan ini secara permanen.
                              </p>
                            </div>
                          </div>

                          {laporanTerpilih.pesan_tanggapan && (
                            <div className="rounded-xl border border-slate-200/80 bg-slate-50 p-4">
                              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                                Alasan Penolakan Tersimpan
                              </p>
                              <p className="mt-1.5 whitespace-pre-wrap text-sm leading-6 text-slate-700">
                                {laporanTerpilih.pesan_tanggapan}
                              </p>
                            </div>
                          )}

                          <div className="flex justify-end border-t border-slate-100 pt-4">
                            <button
                              type="button"
                              onClick={() =>
                                setDeleteTarget({
                                  id_laporan: laporanTerpilih.id_laporan,
                                  deskripsi: laporanTerpilih.deskripsi,
                                  lokasi: laporanTerpilih.lokasi,
                                })
                              }
                              className="inline-flex min-h-[40px] items-center gap-2 rounded-xl bg-red-600 px-4 py-2 text-xs sm:text-sm font-semibold text-white shadow-2xs transition hover:bg-red-700 cursor-pointer"
                            >
                              <Trash2 className="h-4 w-4" />
                              <span>Hapus Laporan</span>
                            </button>
                          </div>
                        </div>
                      ) : canEditTerpilih ? (
                        <>
                          <div className="space-y-5 p-5 sm:p-6">
                            {/* Pilihan Status (Segmented Selection Modern) */}
                            <div>
                              <div className="mb-2 flex items-center justify-between gap-2">
                                <span className="text-xs font-semibold text-slate-700">
                                  Pilih Status Penanganan
                                </span>
                                <span className="text-[11px] text-slate-400">
                                  Mengikuti tahapan berurutan
                                </span>
                              </div>

                              <div
                                role="radiogroup"
                                aria-label="Pilih status laporan"
                                className="grid grid-cols-2 gap-2 sm:grid-cols-3"
                              >
                                {STATUS_LIST.map((status) => {
                                  const diizinkan =
                                    pilihanStatus.includes(status);
                                  const dipilih = statusBaru === status;
                                  const isSaatIni = status === statusSekarang;
                                  const isRejectOption = status === "Ditolak";

                                  return (
                                    <button
                                      key={status}
                                      type="button"
                                      role="radio"
                                      aria-checked={dipilih}
                                      disabled={!diizinkan || menyimpan}
                                      onClick={() => {
                                        setStatusBaru(status);
                                        setError("");
                                      }}
                                      className={`relative flex items-center justify-between gap-2 rounded-xl border px-3 py-2.5 text-left text-xs font-semibold transition ${
                                        dipilih
                                          ? isRejectOption
                                            ? "border-red-500 bg-red-50/90 text-red-800 ring-1 ring-red-500/20"
                                            : "border-[#7A0C0C] bg-[#7A0C0C]/[0.06] text-[#7A0C0C] ring-1 ring-[#7A0C0C]/20"
                                          : diizinkan
                                            ? "border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50 cursor-pointer"
                                            : "border-slate-100 bg-slate-50/70 text-slate-400 cursor-not-allowed opacity-55"
                                      }`}
                                    >
                                      <div className="min-w-0">
                                        <span className="block truncate">
                                          {STATUS_LABEL[status]}
                                        </span>
                                        {isSaatIni && (
                                          <span className="block text-[10px] font-medium text-slate-400">
                                            Saat ini
                                          </span>
                                        )}
                                      </div>

                                      <span
                                        className={`flex h-4.5 w-4.5 shrink-0 items-center justify-center rounded-full border ${
                                          dipilih
                                            ? isRejectOption
                                              ? "border-red-600 bg-red-600 text-white"
                                              : "border-[#7A0C0C] bg-[#7A0C0C] text-white"
                                            : "border-slate-300 bg-white"
                                        }`}
                                      >
                                        {dipilih && (
                                          <Check className="h-3 w-3 stroke-[2.5]" />
                                        )}
                                      </span>
                                    </button>
                                  );
                                })}
                              </div>
                            </div>

                            {/* Indikator Perubahan Status */}
                            {(statusBaru === "Ditolak" ||
                              statusBaru !== statusSekarang) && (
                              <div
                                className={`flex items-start gap-2 rounded-xl border px-3.5 py-2.5 text-xs leading-relaxed ${
                                  statusBaru === "Ditolak"
                                    ? "border-red-200 bg-red-50/80 text-red-800"
                                    : "border-amber-200 bg-amber-50/80 text-amber-800"
                                }`}
                              >
                                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                                <span>
                                  {statusBaru === "Ditolak"
                                    ? "Alasan penolakan wajib diisi agar pelapor mengetahui penyebab laporan ditolak."
                                    : `Status akan diperbarui dari ${STATUS_LABEL[statusSekarang]} menjadi ${STATUS_LABEL[statusBaru]}.`}
                                </span>
                              </div>
                            )}

                            {/* Catatan / Pesan Tanggapan */}
                            <div>
                              <div className="mb-1.5 flex items-center justify-between gap-2">
                                <label
                                  htmlFor="pesanTanggapan"
                                  className="text-xs font-semibold text-slate-700"
                                >
                                  Catatan Tindak Lanjut / Pesan Tanggapan
                                  {statusBaru === "Ditolak" ? (
                                    <span className="ml-1 text-red-600">*</span>
                                  ) : (
                                    <span className="ml-1.5 font-normal text-slate-400">
                                      (Opsional)
                                    </span>
                                  )}
                                </label>
                                <span className="text-[11px] text-slate-400">
                                  {pesanTanggapan.length}/2000
                                </span>
                              </div>

                              <textarea
                                id="pesanTanggapan"
                                value={pesanTanggapan}
                                onChange={(event) =>
                                  setPesanTanggapan(event.target.value)
                                }
                                disabled={menyimpan}
                                maxLength={2000}
                                rows={4}
                                placeholder={
                                  statusBaru === "Ditolak"
                                    ? "Tuliskan alasan penolakan laporan secara jelas..."
                                    : "Tuliskan hasil verifikasi, progres penanganan, atau keterangan tambahan untuk pelapor..."
                                }
                                className="w-full resize-y rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm leading-6 text-slate-800 placeholder:text-slate-400 outline-none transition focus:border-[#7A0C0C] focus:ring-2 focus:ring-[#7A0C0C]/15 disabled:bg-slate-50"
                              />
                            </div>
                          </div>

                          {/* Footer Tombol Aksi Utama */}
                          <div className="flex flex-col-reverse gap-2.5 border-t border-slate-100 bg-slate-50/60 px-5 py-3.5 sm:flex-row sm:items-center sm:justify-end sm:px-6">
                            {adaPerubahanForm && (
                              <button
                                type="button"
                                disabled={menyimpan}
                                onClick={() => {
                                  setStatusBaru(statusSekarang);
                                  setPesanTanggapan(
                                    laporanTerpilih.pesan_tanggapan ?? ""
                                  );
                                  setError("");
                                  setSukses("");
                                }}
                                className="min-h-[40px] rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs sm:text-sm font-semibold text-slate-600 transition hover:bg-slate-100 disabled:opacity-50 cursor-pointer"
                              >
                                Batalkan
                              </button>
                            )}

                            <button
                              type="button"
                              disabled={menyimpan || !adaPerubahanForm}
                              onClick={handleMintaKonfirmasiSimpan}
                              className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-xl bg-[#7A0C0C] px-5 py-2 text-xs sm:text-sm font-semibold text-white shadow-xs transition hover:bg-[#600909] disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer"
                            >
                              {menyimpan ? (
                                <Loader2 className="h-4 w-4 animate-spin" />
                              ) : (
                                <Save className="h-4 w-4" />
                              )}
                              <span>
                                {menyimpan
                                  ? "Menyimpan..."
                                  : "Simpan Perubahan"}
                              </span>
                            </button>
                          </div>
                        </>
                      ) : (
                        <div className="space-y-4 p-5 sm:p-6">
                          <div className="flex items-start gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs sm:text-sm text-slate-600">
                            <Lock className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />
                            <span>
                              Role Anda (<strong>{adminRole}</strong>) hanya
                              memiliki hak akses untuk{" "}
                              <strong>melihat laporan ini</strong> dan tidak
                              dapat mengubah statusnya.
                            </span>
                          </div>

                          {laporanTerpilih.pesan_tanggapan && (
                            <div className="rounded-xl border border-slate-200/80 bg-slate-50 p-4">
                              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                                Tanggapan Tersimpan
                              </p>
                              <p className="mt-1.5 whitespace-pre-wrap text-sm leading-6 text-slate-700">
                                {laporanTerpilih.pesan_tanggapan}
                              </p>
                            </div>
                          )}
                        </div>
                      )}
                    </section>

                    {canTransferTerpilih && transferTarget && (
                      <TransferReportSection
                        key={laporanTerpilih.id_laporan}
                        reportId={laporanTerpilih.id_laporan}
                        reportCode={formatReportCode(laporanTerpilih.id_laporan)}
                        transferTarget={transferTarget}
                        disabled={menyimpan}
                        onTransferred={({ id, message }) => {
                          hasRedirectedRef.current = false;
                          setError("");
                          setLaporan((prev) =>
                            prev.filter((item) => item.id_laporan !== id)
                          );
                          setSuccessModal({
                            title: "Laporan berhasil dipindahkan!",
                            description: message,
                          });
                          redirectTimerRef.current = window.setTimeout(() => {
                            navigateToDashboard();
                          }, 1600);
                        }}
                      />
                    )}
                    </div>

                    {/* Kolom Kanan: Riwayat Status & Tanggapan Tersimpan */}
                    <aside
                      aria-label="Riwayat Status Laporan"
                      className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-xs lg:col-span-5"
                    >
                      <div className="flex items-center justify-between gap-2 border-b border-slate-100 bg-slate-50/60 px-5 py-4 sm:px-6">
                        <div className="flex items-center gap-2">
                          <History className="h-4 w-4 text-[#7A0C0C]" />
                          <h2 className="text-sm sm:text-base font-bold text-slate-900">
                            Riwayat Status
                          </h2>
                        </div>
                        <span className="rounded-full bg-white border border-slate-200 px-2.5 py-0.5 text-[11px] font-semibold text-slate-600">
                          {sortedRiwayatStatus.length} catatan
                        </span>
                      </div>

                      <div className="space-y-4 p-5 sm:p-6">
                        {sortedRiwayatStatus.length === 0 ? (
                          <div className="rounded-xl bg-slate-50 p-4 text-center text-xs text-slate-500">
                            Belum ada riwayat status yang tersedia.
                          </div>
                        ) : (
                          <ol className="space-y-3.5">
                            {sortedRiwayatStatus.map((item, index) => {
                              const status = normalizeStatus(
                                getRiwayatStatus(item)
                              );
                              const badgeStyle = getStatusBadgeStyle(status);

                              return (
                                <li
                                  key={
                                    item.id_status ??
                                    `${getRiwayatTanggal(item)}-${index}`
                                  }
                                  className="flex gap-3"
                                >
                                  <div className="flex flex-col items-center">
                                    <span
                                      className={`mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full ring-4 ring-slate-100 ${badgeStyle.dot}`}
                                    />
                                    {index < sortedRiwayatStatus.length - 1 && (
                                      <span className="mt-1.5 min-h-6 w-px flex-1 bg-slate-200" />
                                    )}
                                  </div>

                                  <div className="min-w-0 flex-1 pb-1">
                                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                                      <span
                                        className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${badgeStyle.badge}`}
                                      >
                                        {STATUS_LABEL[status]}
                                      </span>
                                      <span className="inline-flex items-center gap-1 text-[11px] text-slate-400">
                                        <Clock className="h-3 w-3" />
                                        {formatTanggalWaktu(
                                          getRiwayatTanggal(item)
                                        )}
                                      </span>
                                    </div>

                                    {item.keterangan && (
                                      <p className="mt-1.5 text-xs leading-5 text-slate-600">
                                        {item.keterangan}
                                      </p>
                                    )}

                                    {item.pesan && (
                                      <p className="mt-1.5 text-xs leading-5 text-slate-600">
                                        {item.pesan}
                                      </p>
                                    )}
                                  </div>
                                </li>
                              );
                            })}
                          </ol>
                        )}

                        {canEditTerpilih &&
                          statusSekarang !== "Ditolak" &&
                          laporanTerpilih.pesan_tanggapan && (
                            <div className="border-t border-slate-100 pt-4">
                              <div className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-slate-600">
                                <MessageSquare className="h-3.5 w-3.5 text-[#7A0C0C]" />
                                <span>Tanggapan Terakhir Tersimpan</span>
                              </div>
                              <p className="rounded-xl border border-slate-200/70 bg-slate-50/80 px-3.5 py-2.5 text-xs leading-6 text-slate-700 whitespace-pre-wrap">
                                {laporanTerpilih.pesan_tanggapan}
                              </p>
                            </div>
                          )}
                      </div>
                    </aside>
                  </div>
                </>
              )
            )}
          </div>
        )}
      </main>

      {/* ════════════════════════════════════════════════════════════════
          POPUP KONFIRMASI SEBELUM SIMPAN PERUBAHAN STATUS
      ════════════════════════════════════════════════════════════════ */}
      {isConfirmModalOpen && laporanTerpilih && (
        <div
          onClick={() => {
            if (!menyimpan) setIsConfirmModalOpen(false);
          }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs"
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="confirm-status-title"
          aria-describedby="confirm-status-desc"
        >
          <div
            onClick={(event) => event.stopPropagation()}
            className="w-full max-w-md overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl"
          >
            <div className="flex items-center justify-between gap-2 border-b border-slate-100 px-5 py-4">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-amber-100 text-amber-700">
                  <AlertTriangle className="h-5 w-5" />
                </div>
                <h3
                  id="confirm-status-title"
                  className="text-sm sm:text-base font-bold text-slate-900"
                >
                  Konfirmasi Perubahan Status
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setIsConfirmModalOpen(false)}
                disabled={menyimpan}
                aria-label="Tutup popup konfirmasi"
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-slate-100 text-slate-500 transition hover:bg-slate-200 hover:text-slate-900 disabled:opacity-50 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-4 p-5">
              <p
                id="confirm-status-desc"
                className="text-sm leading-relaxed text-slate-600"
              >
                {statusBaru !== statusSekarang ? (
                  <>
                    Apakah Anda yakin ingin mengubah status laporan{" "}
                    <strong className="text-slate-900">
                      #{formatReportCode(laporanTerpilih.id_laporan)}
                    </strong>{" "}
                    dari{" "}
                    <strong className="text-slate-900">
                      {STATUS_LABEL[statusSekarang]}
                    </strong>{" "}
                    menjadi{" "}
                    <strong className="text-slate-900">
                      {STATUS_LABEL[statusBaru]}
                    </strong>
                    ?
                  </>
                ) : (
                  <>
                    Apakah Anda yakin ingin menyimpan pembaruan catatan tindak
                    lanjut untuk laporan{" "}
                    <strong className="text-slate-900">
                      #{formatReportCode(laporanTerpilih.id_laporan)}
                    </strong>
                    ?
                  </>
                )}
              </p>

              {(laporanTerpilih.group_member_count ?? 1) > 1 && (
                <p className="rounded-xl border border-amber-200 bg-amber-50/80 px-3 py-2 text-xs text-amber-900">
                  Perubahan ini akan otomatis disinkronkan ke{" "}
                  <strong>{laporanTerpilih.group_member_count} laporan</strong>{" "}
                  dalam grup yang sama.
                </p>
              )}

              <div className="flex flex-col-reverse gap-2 pt-1 sm:flex-row sm:justify-end">
                <button
                  type="button"
                  onClick={() => setIsConfirmModalOpen(false)}
                  disabled={menyimpan}
                  className="min-h-[42px] rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 disabled:opacity-60 cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="button"
                  onClick={() => void eksekusiSimpanStatus()}
                  disabled={menyimpan}
                  className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-xl bg-[#7A0C0C] px-5 py-2 text-sm font-semibold text-white transition hover:bg-[#600909] disabled:opacity-60 cursor-pointer"
                >
                  {menyimpan && <Loader2 className="h-4 w-4 animate-spin" />}
                  <span>{menyimpan ? "Menyimpan..." : "Ya, Simpan"}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ════════════════════════════════════════════════════════════════
          POPUP NOTIFIKASI SUKSES + PENGALIHAN OTOMATIS KE DASHBOARD
      ════════════════════════════════════════════════════════════════ */}
      {successModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-labelledby="success-status-title"
          aria-describedby="success-status-desc"
        >
          <div className="w-full max-w-sm overflow-hidden rounded-2xl border border-slate-200 bg-white p-6 text-center shadow-2xl">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-emerald-100 text-emerald-600">
              <CheckCircle2 className="h-6 w-6" />
            </div>

            <h3
              id="success-status-title"
              className="mt-4 text-base font-bold text-slate-900"
            >
              {successModal.title}
            </h3>
            <p
              id="success-status-desc"
              className="mt-1.5 text-sm leading-relaxed text-slate-600"
            >
              {successModal.description}
            </p>

            <div className="mt-4 inline-flex items-center gap-2 rounded-full bg-slate-100 px-3 py-1 text-xs font-medium text-slate-500">
              <Loader2 className="h-3.5 w-3.5 animate-spin text-[#7A0C0C]" />
              <span>Mengalihkan ke halaman Dashboard...</span>
            </div>

            <div className="mt-5">
              <button
                type="button"
                onClick={navigateToDashboard}
                className="w-full min-h-[42px] rounded-xl bg-[#7A0C0C] px-5 py-2 text-sm font-semibold text-white transition hover:bg-[#600909] cursor-pointer"
              >
                Ke Dashboard Sekarang
              </button>
            </div>
          </div>
        </div>
      )}

      <DeleteRejectedReportModal
        report={deleteTarget}
        isOpen={deleteTarget !== null}
        onClose={() => setDeleteTarget(null)}
        onDeleted={(deletedId) => {
          setDeleteTarget(null);
          setDeletedReportId(deletedId);
          setLaporanTerpilih(null);
          setActivePhotoIndex(null);
          setLaporan((prev) =>
            prev.filter((item) => item.id_laporan !== deletedId)
          );
          setError("");
          setSukses(
            `Laporan #${deletedId} yang berstatus Ditolak berhasil dihapus dari sistem.`
          );
        }}
      />

      <ImagePreviewModal
        images={fotoList.map(getFotoUrl)}
        activeIndex={activePhotoIndex}
        onClose={() => setActivePhotoIndex(null)}
        onChangeIndex={setActivePhotoIndex}
        titlePrefix="Foto Bukti"
      />
    </div>
  );
}

export default function UbahStatusLaporanPage() {
  return (
    <Suspense
      fallback={
        <div className="flex flex-1 w-full items-center justify-center bg-[#F8F9FA] py-20">
          <div className="flex flex-col items-center gap-3">
            <div className="h-8 w-8 animate-spin rounded-full border-4 border-[#7A0C0C]/20 border-t-[#7A0C0C]" />
            <p className="text-sm font-medium text-slate-600">
              Memuat halaman status laporan...
            </p>
          </div>
        </div>
      }
    >
      <UbahStatusLaporanContent />
    </Suspense>
  );
}
