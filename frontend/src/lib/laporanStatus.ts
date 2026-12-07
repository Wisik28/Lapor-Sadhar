export type StatusLaporanTerkini =
  | "Terkirim"
  | "Diproses"
  | "Selesai"
  | "Ditolak";

/**
 * Normalisasi status laporan (termasuk data legacy Diverifikasi/Terverifikasi/Proses)
 * ke 4 status kanonik: Terkirim -> Diproses / Ditolak -> Selesai.
 */
export function normalizeLaporanStatus(value?: string | null): StatusLaporanTerkini {
  const status = (value ?? "Terkirim")
    .trim()
    .toLowerCase()
    .replace(/[_-]/g, " ")
    .replace(/\s+/g, " ");

  if (status.includes("tolak")) return "Ditolak";
  if (status.includes("selesai")) return "Selesai";
  if (
    status.includes("proses") ||
    status.includes("kerja") ||
    status.includes("verifikasi")
  ) {
    return "Diproses";
  }

  return "Terkirim";
}

/**
 * Mengembalikan true jika laporan sudah selesai ditangani (Selesai) atau ditolak (Ditolak)
 * sehingga masuk ke arsip Riwayat Laporan.
 */
export function isArchivedLaporanStatus(value?: string | null): boolean {
  const normalized = normalizeLaporanStatus(value);
  return normalized === "Selesai" || normalized === "Ditolak";
}

/**
 * Mengembalikan true jika laporan masih aktif (Terkirim atau Diproses)
 * sehingga ditampilkan di Dashboard.
 */
export function isActiveLaporanStatus(value?: string | null): boolean {
  return !isArchivedLaporanStatus(value);
}
