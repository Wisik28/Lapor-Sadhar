"use client";

import { useState } from "react";
import { AlertCircle, ArrowRightLeft, Loader2, Send } from "lucide-react";
import { adminLaporanApi } from "@/lib/api";
import { formatUserFriendlyError } from "@/lib/networkError";
import type { getTransferTarget } from "@/lib/admin-positions";

export type TransferTargetInfo = ReturnType<typeof getTransferTarget>;

export interface TransferReportSectionProps {
  reportId: number;
  reportCode?: string;
  transferTarget: TransferTargetInfo;
  disabled?: boolean;
  variant?: "default" | "maroon-card";
  onLoadingChange?: (loading: boolean) => void;
  onTransferred: (result: { id: number; code: string; message: string }) => void;
}

export default function TransferReportSection({
  reportId,
  reportCode,
  transferTarget,
  disabled = false,
  variant = "default",
  onLoadingChange,
  onTransferred,
}: TransferReportSectionProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [note, setNote] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const code = reportCode || String(reportId).padStart(3, "0");

  const handleConfirm = async () => {
    if (loading || disabled) return;

    setLoading(true);
    onLoadingChange?.(true);
    setError(null);

    try {
      const res = await adminLaporanApi.transferKategori(
        reportId,
        transferTarget.targetKategori,
        note
      );

      const message =
        res?.message ||
        `Laporan #${code} berhasil dipindahkan ke Admin ${transferTarget.targetUnit} (${transferTarget.targetKategori}).`;

      setIsOpen(false);
      setNote("");
      onTransferred({ id: reportId, code, message });
    } catch (err: unknown) {
      setError(
        formatUserFriendlyError(
          err,
          "action",
          "Gagal memindahkan laporan ke unit tujuan. Silakan coba lagi."
        )
      );
    } finally {
      setLoading(false);
      onLoadingChange?.(false);
    }
  };

  if (variant === "maroon-card") {
    return (
      <div className="rounded-xl border border-[#6E0D14]/45 border-l-4 border-l-[#6E0D14] bg-[#F6ECEC] p-6 space-y-4">
        <div className="space-y-3">
          <div className="w-11 h-11 rounded-xl bg-[#EAD5D7] text-[#6E0D14] flex items-center justify-center shrink-0">
            <ArrowRightLeft className="w-5 h-5 stroke-[2]" />
          </div>

          <div className="space-y-1.5">
            <h4 className="text-base font-extrabold text-[#1A1415] leading-snug">
              Salah Kategori? Pindahkan ke Admin {transferTarget.targetUnit}
            </h4>
            <p className="text-sm text-[#4A4243] leading-relaxed">
              Kirim tiket ini ke{" "}
              <span className="font-semibold text-[#1A1415]">
                {transferTarget.targetUnitFull}
              </span>{" "}
              jika laporan seharusnya masuk kategori{" "}
              <span className="font-semibold text-[#1A1415]">
                {transferTarget.targetKategori}
              </span>
              .
            </p>
          </div>
        </div>

        {!isOpen && (
          <button
            type="button"
            disabled={disabled || loading}
            onClick={() => {
              setError(null);
              setIsOpen(true);
            }}
            className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border border-[#6E0D14]/70 bg-white hover:bg-[#6E0D14] text-[#6E0D14] hover:text-white text-sm font-bold transition-colors cursor-pointer disabled:opacity-50"
          >
            <ArrowRightLeft className="w-4 h-4" />
            <span>Pindahkan ke {transferTarget.targetUnit}</span>
          </button>
        )}

        {isOpen && (
          <div className="pt-4 border-t border-[#6E0D14]/20 space-y-3">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="px-2.5 py-1 rounded-lg bg-white border border-[#E5E0E0] font-semibold text-[#1A1415]">
                {transferTarget.sourceUnit} ({transferTarget.sourceKategori})
              </span>
              <ArrowRightLeft className="w-3.5 h-3.5 text-[#6E0D14] shrink-0" />
              <span className="px-2.5 py-1 rounded-lg bg-[#6E0D14] font-bold text-white">
                {transferTarget.targetUnit} ({transferTarget.targetKategori})
              </span>
            </div>

            <div>
              <label
                htmlFor={`transfer-catatan-${reportId}`}
                className="block text-xs font-bold text-[#1A1415] mb-1.5"
              >
                Catatan Pemindahan{" "}
                <span className="text-[#524A4B] font-normal">(opsional)</span>
              </label>
              <input
                id={`transfer-catatan-${reportId}`}
                type="text"
                maxLength={500}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                disabled={loading || disabled}
                placeholder={`Contoh: Keluhan terkait ${transferTarget.targetKategori.toLowerCase()}, diteruskan ke ${transferTarget.targetUnit}`}
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#D4BFC1] bg-white text-xs sm:text-sm text-[#1A1415] placeholder:text-[#7A7071] focus:outline-none focus:ring-2 focus:ring-[#6E0D14]/20 focus:border-[#6E0D14]"
              />
            </div>

            {error && (
              <div
                role="alert"
                className="flex items-center gap-2 px-3 py-2 rounded-xl bg-white border border-[#6E0D14]/40 text-xs text-[#6E0D14] font-medium"
              >
                <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  setIsOpen(false);
                  setError(null);
                  setNote("");
                }}
                disabled={loading}
                className="min-h-[40px] px-4 py-2 rounded-xl border border-[#CFC8C8] bg-white hover:bg-[#FAFAFA] text-[#1A1415] text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={() => void handleConfirm()}
                disabled={loading || disabled}
                className="min-h-[40px] inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-[#6E0D14] hover:bg-[#590A10] text-white text-xs font-bold transition-colors cursor-pointer disabled:opacity-60"
              >
                {loading ? (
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
    );
  }

  return (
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

        {!isOpen && (
          <button
            type="button"
            disabled={disabled || loading}
            onClick={() => {
              setError(null);
              setIsOpen(true);
            }}
            className="w-full sm:w-auto shrink-0 min-h-[38px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl border border-amber-300 bg-white hover:bg-amber-100/70 text-amber-800 text-xs font-bold transition-colors cursor-pointer shadow-2xs disabled:opacity-50"
          >
            <ArrowRightLeft className="w-3.5 h-3.5" />
            <span>Pindahkan ke {transferTarget.targetUnit}</span>
          </button>
        )}
      </div>

      {isOpen && (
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
              htmlFor={`transfer-catatan-${reportId}`}
              className="block text-xs font-semibold text-gray-700 mb-1"
            >
              Catatan Pemindahan{" "}
              <span className="text-gray-400 font-normal">(opsional)</span>
            </label>
            <input
              id={`transfer-catatan-${reportId}`}
              type="text"
              maxLength={500}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              disabled={loading || disabled}
              placeholder={`Contoh: Keluhan terkait ${transferTarget.targetKategori.toLowerCase()}, diteruskan ke ${transferTarget.targetUnit}`}
              className="w-full px-3 py-2 rounded-xl border border-amber-200 bg-white text-xs sm:text-sm text-gray-800 placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-[#7A0C0C]/30 focus:border-[#7A0C0C]"
            />
          </div>

          {error && (
            <div
              role="alert"
              className="flex items-center gap-2 px-3 py-2 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700"
            >
              <AlertCircle className="w-3.5 h-3.5 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => {
                setIsOpen(false);
                setError(null);
                setNote("");
              }}
              disabled={loading}
              className="min-h-[38px] px-3.5 py-1.5 rounded-xl border border-gray-300 bg-white hover:bg-gray-50 text-gray-700 text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50"
            >
              Batal
            </button>
            <button
              type="button"
              onClick={() => void handleConfirm()}
              disabled={loading || disabled}
              className="min-h-[38px] inline-flex items-center justify-center gap-1.5 px-4 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold shadow-xs transition-colors cursor-pointer disabled:opacity-60"
            >
              {loading ? (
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
  );
}

