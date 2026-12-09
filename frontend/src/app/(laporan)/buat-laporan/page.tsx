'use client';

import React, { useState, useMemo, useRef, useEffect } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { motion, AnimatePresence } from 'framer-motion';
import {
  AlertCircle,
  CheckCircle2,
  X,
  Upload,
  Send,
  Loader2,
  Wrench,
  Sparkles,
  Building2,
  Camera,
  ZoomIn,
  Check,
  Lightbulb,
  Trash2,
  ArrowRight,
  Navigation,
  RefreshCw,
  WifiOff,
  Save,
  AlertTriangle,
  Menu,
  User,
} from 'lucide-react';
import Sidebar from '@/components/Sidebar';
import ImagePreviewModal from '@/components/ImagePreviewModal';
import { useAuthProtection } from '@/lib/useAuth';
import { useBuatLaporan } from '@/hooks/useBuatLaporan';

const KATEGORI_OPTIONS = [
  {
    value: 'Fasilitas',
    label: 'Fasilitas',
    subtitle: 'Kerusakan ruang kelas, AC, proyektor, listrik, furnitur, atau peralatan kampus.',
    icon: Wrench,
  },
  {
    value: 'Kebersihan',
    label: 'Kebersihan',
    subtitle: 'Sampah menumpuk, toilet kotor, kebocoran, area berbau, atau kebersihan taman.',
    icon: Sparkles,
  },
] as const;

const KAMPUS_OPTIONS = [
  { value: 'Kampus I', code: 'K-I', label: 'Kampus 1', area: 'Mrican' },
  { value: 'Kampus II', code: 'K-II', label: 'Kampus 2', area: 'Mrican' },
  { value: 'Kampus III', code: 'K-III', label: 'Kampus 3', area: 'Paingan' },
  { value: 'Kampus IV', code: 'K-IV', label: 'Kampus 4', area: 'Kentungan' },
] as const;

const LOKASI_PRESETS = [
  'Ruang Kelas',
  'Toilet',
  'Koridor',
  'Laboratorium',
  'Perpustakaan',
  'Area Parkir',
];

export default function BuatLaporanPage() {
  const router = useRouter();
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [previewIndex, setPreviewIndex] = useState<number | null>(null);
  const [isClearConfirmOpen, setIsClearConfirmOpen] = useState(false);
  const [isHeaderScrolled, setIsHeaderScrolled] = useState(false);
  const mainRef = useRef<HTMLElement>(null);
  const detailLokasiInputRef = useRef<HTMLInputElement>(null);

  // Auth hooks
  const { isLoading: authLoading, user: authUser } = useAuthProtection();
  const currentUser = useMemo(() => {
    if (!authLoading && authUser) {
      return {
        nama: authUser.nama,
        role: authUser.role || (authUser.tipe_user === 'karyawan' ? 'Karyawan' : 'Mahasiswa'),
        nim: authUser.nim || authUser.nomor_identitas || '',
      };
    }
    return { nama: 'Pengguna', role: 'Mahasiswa', nim: '' };
  }, [authLoading, authUser]);

  // Tanggal otomatis hari ini untuk tampilan pratinjau (tanggal submit aktual ditentukan saat dikirim)
  const today = useMemo(() => new Date().toISOString().split('T')[0], []);

  const {
    state,
    draftStatus,
    draftSavedAt,
    draftRestored,
    hasSavedDraft,
    clearForm,
    clearError,
    clearSuccess,
    dismissDraftRestored,
    updateField,
    addAttachment,
    removeAttachment,
    submit,
  } = useBuatLaporan(today, currentUser.nim || null, !authLoading);

  const formattedDraftTime = useMemo(() => {
    if (!draftSavedAt) return '';
    const date = new Date(draftSavedAt);
    if (Number.isNaN(date.getTime())) return '';
    return date.toLocaleTimeString('id-ID', {
      hour: '2-digit',
      minute: '2-digit',
    });
  }, [draftSavedAt]);

  // Smooth scroll to top when error banner appears
  useEffect(() => {
    if (state.error) {
      mainRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }, [state.error]);

  // Close success or clear-confirmation popup with Escape key
  useEffect(() => {
    if (!state.success && !isClearConfirmOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        if (isClearConfirmOpen) {
          setIsClearConfirmOpen(false);
        } else if (state.success) {
          clearSuccess();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [state.success, isClearConfirmOpen, clearSuccess]);

  // Compute live form progress
  const checklist = useMemo(
    () => [
      { key: 'kategori', label: 'Kategori laporan', done: Boolean(state.kategori) },
      {
        key: 'lokasi',
        label: 'Kampus & detail lokasi',
        done: Boolean(state.lokasiKampus.trim() && state.detailLokasi.trim()),
      },
      {
        key: 'deskripsi',
        label: 'Deskripsi masalah',
        done: state.deskripsi.trim().length > 0,
      },
      {
        key: 'foto',
        label: 'Bukti foto (min. 1)',
        done: state.attachments.length > 0,
      },
    ],
    [state.kategori, state.lokasiKampus, state.detailLokasi, state.deskripsi, state.attachments.length]
  );

  const completedCount = useMemo(
    () => checklist.filter((item) => item.done).length,
    [checklist]
  );
  const progressPercent = Math.round((completedCount / checklist.length) * 100);
  const isReadyToSubmit = completedCount === checklist.length;
  const hasAnyInput = Boolean(
    state.kategori ||
      state.lokasiKampus ||
      state.detailLokasi ||
      state.deskripsi ||
      state.attachments.length > 0
  );

  const previewImages = useMemo(
    () => state.attachments.map((item) => item.url),
    [state.attachments]
  );

  const queueFiles = (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    const remainingSlots = Math.max(0, 5 - state.attachments.length);
    if (remainingSlots === 0) return;

    const validImages = Array.from(fileList)
      .filter((file) => file.type.startsWith('image/'))
      .slice(0, remainingSlots);

    validImages.forEach((file) => {
      addAttachment(file);
    });
  };

  const handleAddAttachment = (e: React.ChangeEvent<HTMLInputElement>) => {
    queueFiles(e.target.files);
    e.target.value = '';
  };

  const handleDragOver = (e: React.DragEvent<HTMLLabelElement>) => {
    e.preventDefault();
    e.stopPropagation();
    if (!isDragging) setIsDragging(true);
  };

  const handleDragLeave = (e: React.DragEvent<HTMLLabelElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
  };

  const handleDrop = (e: React.DragEvent<HTMLLabelElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
    queueFiles(e.dataTransfer.files);
  };

  const handleSelectLokasiPreset = (preset: string) => {
    const current = state.detailLokasi.trim();
    const startsWithPreset = LOKASI_PRESETS.some((p) =>
      current.toLowerCase().startsWith(p.toLowerCase())
    );
    if (!current || startsWithPreset) {
      updateField('detailLokasi', `${preset} `);
    } else {
      updateField('detailLokasi', `${preset} - ${current}`);
    }
    detailLokasiInputRef.current?.focus();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await submit(currentUser.nim);
  };

  const handleConfirmClearForm = async () => {
    setPreviewIndex(null);
    setIsClearConfirmOpen(false);
    await clearForm();
  };

  // Sinkronkan warna latar Sticky Navbar saat konten utama di-scroll
  useEffect(() => {
    if (authLoading) return;
    const mainEl = mainRef.current;
    if (!mainEl) return;

    const handleScroll = () => {
      setIsHeaderScrolled(mainEl.scrollTop > 8);
    };

    handleScroll();
    mainEl.addEventListener('scroll', handleScroll, { passive: true });
    return () => mainEl.removeEventListener('scroll', handleScroll);
  }, [authLoading]);

  if (authLoading) {
    return (
      <div className="flex h-[100dvh] md:h-screen w-full items-center justify-center bg-white">
        <div className="flex flex-col items-center gap-3.5 bg-white px-8 py-6 rounded-2xl border border-[#D6C7C8]">
          <div className="w-10 h-10 border-4 border-[#F2E6E7] border-t-[#6E0D14] rounded-full animate-spin" />
          <p className="text-[#4A4243] text-sm font-semibold">Memeriksa autentikasi...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-[100dvh] md:h-screen w-full overflow-hidden bg-white font-sans antialiased text-[#1A1415]">
      <Sidebar isOpenMobile={isSidebarOpen} onCloseMobile={() => setIsSidebarOpen(false)} />

      <div className="flex-1 flex flex-col h-full min-w-0 overflow-hidden bg-white">
        <main
          ref={mainRef}
          className="relative flex-1 overflow-y-auto bg-white flex flex-col"
        >
          {/* 1. Sticky Navbar — Transparan menyatu dengan hero di posisi atas, solid Deep Maroon saat scroll */}
          <header
            className={`sticky top-0 z-30 shrink-0 h-16 text-white transition-colors duration-200 ${
              isHeaderScrolled
                ? 'bg-[#6E0D14] shadow-[0_2px_12px_rgba(40,4,8,0.22)]'
                : 'bg-transparent'
            }`}
          >
            <div className="max-w-xl mx-auto w-full h-full px-5 sm:px-6 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <button
                  type="button"
                  onClick={() => setIsSidebarOpen(true)}
                  aria-label="Buka menu navigasi"
                  className="md:hidden flex items-center justify-center w-10 h-10 -ml-2 rounded-xl text-white hover:bg-white/10 active:bg-white/15 transition-colors shrink-0 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-white/80"
                >
                  <Menu className="w-6 h-6 stroke-[2]" />
                </button>
                <h1 className="text-[19px] sm:text-xl font-bold tracking-tight text-white truncate drop-shadow-[0_1px_2px_rgba(0,0,0,0.2)]">
                  Buat Laporan
                </h1>
              </div>

              <Link
                href="/profile"
                aria-label="Profil pengguna"
                title={`${currentUser.nama} (${currentUser.role})`}
                className="w-10 h-10 rounded-full bg-white text-[#6E0D14] hover:bg-[#F2E6E7] transition-colors flex items-center justify-center shrink-0 shadow-xs focus:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-[#6E0D14]"
              >
                <User className="w-5 h-5 stroke-[2]" />
              </Link>
            </div>
          </header>

          {/* Hero Section — Menyatu mulus di belakang Sticky Navbar dengan latar bg_laporan1.jpeg + gradasi Deep Maroon */}
          <section className="relative shrink-0 -mt-16 bg-[#6E0D14] text-white overflow-hidden pt-[82px] pb-12 sm:pt-[88px] sm:pb-14">
            {/* Layer 1: Foto Kampus USD (bg_laporan1.jpeg) */}
            <Image
              src="/assets/bg_laporan1.jpeg"
              alt=""
              fill
              priority
              sizes="100vw"
              aria-hidden="true"
              className="pointer-events-none object-cover object-[center_45%] sm:object-[center_42%] scale-[1.01] select-none"
            />

            {/* Layer 2: Multi-stop Deep Maroon Gradient Overlay */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0"
              style={{
                background:
                  'linear-gradient(180deg, rgba(110, 13, 20, 0.88) 0%, rgba(110, 13, 20, 0.75) 48%, rgba(92, 9, 15, 0.95) 100%)',
              }}
            />

            {/* Layer 3: Subtle Vignette untuk kontras & keterbacaan teks optimal */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0"
              style={{
                background:
                  'radial-gradient(ellipse at 50% 35%, rgba(110, 13, 20, 0.05) 0%, rgba(58, 5, 9, 0.32) 100%)',
              }}
            />

            <div className="relative z-10 max-w-xl mx-auto px-5 sm:px-6 drop-shadow-[0_1px_2px_rgba(0,0,0,0.22)]">
              <motion.div
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.3, ease: 'easeOut' }}
              >
                <h2 className="text-[26px] sm:text-[30px] font-bold tracking-tight leading-[1.22] text-white">
                  Halo, {currentUser.nama.split(' ')[0]}! Ada kendala di sekitar kampus?
                </h2>
                <p className="mt-3 text-[13.5px] sm:text-sm text-white/85 leading-relaxed">
                  Laporkan kerusakan fasilitas atau masalah kebersihan dengan jelas beserta bukti foto agar tim pengelola Universitas Sanata Dharma dapat menindaklanjuti lebih cepat.
                </p>

                {/* Indikator Auto-Save Draf (seragam palet maroon-putih) */}
                {(draftStatus === 'saving' || draftStatus === 'saved' || draftRestored) && (
                  <div
                    role="status"
                    aria-live="polite"
                    className="mt-4 inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-semibold bg-white/12 text-white border border-white/25"
                  >
                    <Save className="w-3.5 h-3.5 shrink-0 text-white/90" />
                    <span>
                      {draftRestored
                        ? `Draf dipulihkan${formattedDraftTime ? ` (${formattedDraftTime})` : ''}`
                        : draftStatus === 'saving'
                          ? 'Menyimpan draf...'
                          : `Draf tersimpan otomatis${formattedDraftTime ? ` • ${formattedDraftTime}` : ''}`}
                    </span>
                    {draftRestored && (
                      <button
                        type="button"
                        onClick={dismissDraftRestored}
                        aria-label="Tutup pemberitahuan draf"
                        className="ml-0.5 p-0.5 rounded-full hover:bg-white/20 transition-colors cursor-pointer"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                )}
              </motion.div>
            </div>
          </section>

          {/* Form Container Sheet — Putih Bersih melengkung di atas Hero */}
          <div className="relative z-10 flex-1 bg-white rounded-t-3xl -mt-5">
            <div className="max-w-xl mx-auto px-5 sm:px-6 pt-7 pb-14 space-y-7">
              {/* Error Alert (dengan opsi Retry untuk error jaringan/server) */}
              <AnimatePresence mode="wait">
                {state.error && (
                  <motion.div
                    key="error-alert"
                    role="alert"
                    initial={{ opacity: 0, y: -8 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -8 }}
                    transition={{ duration: 0.2 }}
                    className="flex flex-col sm:flex-row sm:items-center gap-3 px-4 py-3.5 rounded-2xl bg-[#F2E6E7] border border-[#6E0D14]/40 text-[#1A1415] text-sm"
                  >
                    <div className="flex items-start sm:items-center gap-3 flex-1 min-w-0">
                      <div className="w-8 h-8 rounded-xl bg-[#6E0D14] text-white flex items-center justify-center shrink-0">
                        {state.isRetryableError ? (
                          <WifiOff className="w-4 h-4" />
                        ) : (
                          <AlertCircle className="w-4 h-4" />
                        )}
                      </div>
                      <div className="flex-1 pt-0.5 sm:pt-0 min-w-0">
                        <p className="font-bold text-[#6E0D14] text-xs uppercase tracking-wider mb-0.5">
                          {state.isRetryableError ? 'Gagal Mengirim Laporan' : 'Periksa Kembali Formulir'}
                        </p>
                        <p className="text-sm text-[#1A1415] leading-relaxed">{state.error}</p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
                      {state.isRetryableError && (
                        <button
                          type="button"
                          onClick={() => void submit(currentUser.nim)}
                          disabled={state.loading}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#6E0D14] hover:bg-[#7A0E16] text-white text-xs font-bold transition-colors cursor-pointer disabled:opacity-60"
                        >
                          <RefreshCw className={`w-3.5 h-3.5 ${state.loading ? 'animate-spin' : ''}`} />
                          <span>Coba Lagi</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => clearError()}
                        aria-label="Tutup pesan kesalahan"
                        className="p-1.5 rounded-lg text-[#6E0D14] hover:bg-[#6E0D14]/10 transition-colors shrink-0 cursor-pointer"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>

              {/* FORM */}
              <form onSubmit={handleSubmit} className="space-y-7">
                {/* 2. SECTION 01: KATEGORI LAPORAN */}
                <section aria-labelledby="section-kategori" className="space-y-4">
                  <div className="flex items-center gap-3">
                    <span className="w-9 h-9 rounded-2xl bg-[#6E0D14] text-white text-xs font-bold tracking-wide flex items-center justify-center shrink-0">
                      01
                    </span>
                    <h3
                      id="section-kategori"
                      className="text-lg font-bold text-[#1A1415] tracking-tight"
                    >
                      Kategori Laporan
                    </h3>
                  </div>

                  {/* Kartu Pilihan Horizontal Full-Width */}
                  <div className="space-y-3.5">
                    {KATEGORI_OPTIONS.map((option) => {
                      const Icon = option.icon;
                      const isSelected = state.kategori === option.value;
                      return (
                        <button
                          key={option.value}
                          type="button"
                          aria-pressed={isSelected}
                          onClick={() => updateField('kategori', option.value)}
                          className={`group w-full text-left rounded-2xl transition-colors duration-150 cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-[#6E0D14] focus-visible:ring-offset-2 ${
                            isSelected
                              ? 'border-2 border-[#6E0D14] bg-[#6E0D14]/[0.03] p-[15px] sm:p-[19px]'
                              : 'border border-[#A38A8C] bg-white hover:border-[#6E0D14]/70 p-4 sm:p-5'
                          }`}
                        >
                          <div className="flex items-start gap-4">
                            <div className="w-12 h-12 rounded-2xl bg-[#F2E6E7] text-[#6E0D14] flex items-center justify-center shrink-0">
                              <Icon className="w-5 h-5 stroke-[2]" />
                            </div>
                            <div className="flex-1 min-w-0">
                              <p className="text-[15px] font-bold text-[#1A1415] leading-snug">
                                {option.label}
                              </p>
                              <p className="text-[13px] text-[#4A4243] mt-1 leading-relaxed">
                                {option.subtitle}
                              </p>
                            </div>
                            {/* Radio button bersih */}
                            <div
                              aria-hidden="true"
                              className={`w-5 h-5 rounded-full flex items-center justify-center shrink-0 mt-0.5 transition-colors ${
                                isSelected
                                  ? 'border-2 border-[#6E0D14] bg-[#6E0D14]'
                                  : 'border-[1.5px] border-[#9C8284] bg-white group-hover:border-[#6E0D14]'
                              }`}
                            >
                              {isSelected && <span className="w-2 h-2 rounded-full bg-white" />}
                            </div>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </section>

                {/* 3. SECTION 02: LOKASI KEJADIAN & DETAIL LOKASI */}
                <section aria-labelledby="section-lokasi" className="space-y-5 pt-1">
                  <div className="flex items-center gap-3">
                    <span className="w-9 h-9 rounded-2xl bg-[#6E0D14] text-white text-xs font-bold tracking-wide flex items-center justify-center shrink-0">
                      02
                    </span>
                    <h3
                      id="section-lokasi"
                      className="text-lg font-bold text-[#1A1415] tracking-tight"
                    >
                      Lokasi Kejadian
                    </h3>
                  </div>

                  {/* Grid Kampus 2 Kolom */}
                  <div className="grid grid-cols-2 gap-3">
                    {KAMPUS_OPTIONS.map((kampus) => {
                      const isSelected = state.lokasiKampus === kampus.value;
                      return (
                        <button
                          key={kampus.value}
                          type="button"
                          aria-pressed={isSelected}
                          onClick={() => updateField('lokasiKampus', kampus.value)}
                          className={`group relative rounded-2xl text-left transition-colors duration-150 cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-[#6E0D14] focus-visible:ring-offset-2 ${
                            isSelected
                              ? 'border-2 border-[#6E0D14] bg-[#6E0D14]/[0.04] p-[15px]'
                              : 'border border-[#A38A8C] bg-white hover:border-[#6E0D14]/70 p-4'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <Building2 className="w-5 h-5 stroke-[1.8] text-[#6E0D14]" />
                            {isSelected && (
                              <span className="w-5 h-5 rounded-full bg-[#6E0D14] text-white flex items-center justify-center shrink-0">
                                <Check className="w-3 h-3 stroke-[3]" />
                              </span>
                            )}
                          </div>
                          <p className="text-[15px] font-bold text-[#1A1415] mt-2.5 leading-tight">
                            {kampus.label}
                          </p>
                          <p className="text-xs text-[#4A4243] mt-0.5">{kampus.area}</p>
                        </button>
                      );
                    })}
                  </div>

                  {/* Detail Lokasi / Ruangan + Quick-Select Chips */}
                  <div className="space-y-3 pt-1">
                    <label
                      htmlFor="detail-lokasi"
                      className="block text-[15px] font-bold text-[#1A1415]"
                    >
                      Detail Lokasi / Ruangan <span className="text-[#6E0D14]">*</span>
                    </label>
                    <div className="relative">
                      <div className="pointer-events-none absolute inset-y-0 left-0 pl-4 flex items-center text-[#6E0D14]">
                        <Navigation className="w-4 h-4 stroke-[2]" />
                      </div>
                      <input
                        ref={detailLokasiInputRef}
                        id="detail-lokasi"
                        type="text"
                        placeholder="Ruang Kelas K.205"
                        value={state.detailLokasi}
                        onChange={(e) => updateField('detailLokasi', e.target.value)}
                        required
                        className="w-full min-h-[50px] pl-11 pr-4 py-3 rounded-2xl border border-[#9C8284] bg-white hover:border-[#6E0D14]/75 focus:border-[#6E0D14] focus:ring-2 focus:ring-[#6E0D14]/15 text-[15px] text-[#1A1415] placeholder:text-[#6E5A5C] transition-colors outline-none"
                      />
                    </div>

                    <div className="flex flex-wrap items-center gap-2 pt-0.5">
                      {LOKASI_PRESETS.map((preset) => (
                        <button
                          key={preset}
                          type="button"
                          onClick={() => handleSelectLokasiPreset(preset)}
                          className="min-h-[36px] px-3.5 py-1.5 rounded-full text-xs font-medium bg-white hover:bg-[#F2E6E7] text-[#1A1415] hover:text-[#6E0D14] border border-[#9C8284] hover:border-[#6E0D14] transition-colors cursor-pointer"
                        >
                          + {preset}
                        </button>
                      ))}
                    </div>
                  </div>
                </section>

                {/* Divider tipis sebelum Section 03 */}
                <hr className="border-0 border-t border-[#D6C7C8]" />

                {/* 4. SECTION 03: DESKRIPSI & BUKTI FOTO */}
                <section aria-labelledby="section-deskripsi" className="space-y-6">
                  <div className="flex items-center gap-3">
                    <span className="w-9 h-9 rounded-2xl bg-[#6E0D14] text-white text-xs font-bold tracking-wide flex items-center justify-center shrink-0">
                      03
                    </span>
                    <h3
                      id="section-deskripsi"
                      className="text-lg font-bold text-[#1A1415] tracking-tight"
                    >
                      Deskripsi &amp; Bukti Foto
                    </h3>
                  </div>

                  {/* Deskripsi Masalah */}
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <label
                        htmlFor="deskripsi-masalah"
                        className="block text-[15px] font-bold text-[#1A1415]"
                      >
                        Deskripsi Masalah <span className="text-[#6E0D14]">*</span>
                      </label>
                      <span className="inline-flex items-center px-3 py-1 rounded-full bg-[#F2E6E7] text-[#6E0D14] text-xs font-semibold">
                        {state.deskripsi.trim().length} karakter
                      </span>
                    </div>
                    <textarea
                      id="deskripsi-masalah"
                      rows={4}
                      placeholder="Tuliskan deskripsi permasalahan yang anda temukan di sini..."
                      value={state.deskripsi}
                      onChange={(e) => updateField('deskripsi', e.target.value)}
                      required
                      className="w-full px-4 py-3.5 rounded-2xl border border-[#9C8284] bg-white hover:border-[#6E0D14]/75 focus:border-[#6E0D14] focus:ring-2 focus:ring-[#6E0D14]/15 text-[15px] text-[#1A1415] placeholder:text-[#6E5A5C] transition-colors outline-none resize-y min-h-[136px] leading-relaxed"
                    />
                  </div>

                  {/* Foto / Lampiran Bukti */}
                  <div className="space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <label className="block text-[15px] font-bold text-[#1A1415]">
                        Foto / Lampiran Bukti <span className="text-[#6E0D14]">*</span>
                      </label>
                      <span
                        className={`inline-flex items-center gap-1.5 px-3.5 py-1 rounded-full text-xs font-bold border transition-colors ${
                          state.attachments.length > 0
                            ? 'bg-[#F2E6E7] text-[#6E0D14] border-[#6E0D14]'
                            : 'bg-white text-[#6E0D14] border-[#6E0D14]/80'
                        }`}
                      >
                        <Camera className="w-3.5 h-3.5 text-[#6E0D14]" />
                        <span>{state.attachments.length} / 5</span>
                      </span>
                    </div>

                    {/* Dropzone when empty */}
                    {state.attachments.length === 0 ? (
                      <label
                        onDragOver={handleDragOver}
                        onDragLeave={handleDragLeave}
                        onDrop={handleDrop}
                        className={`group cursor-pointer relative flex flex-col items-center justify-center text-center rounded-2xl border-2 border-dashed px-6 py-9 transition-colors duration-150 ${
                          isDragging
                            ? 'border-[#6E0D14] bg-[#F2E6E7]/50'
                            : 'border-[#7A3B40]/70 hover:border-[#6E0D14] bg-white'
                        }`}
                      >
                        <div className="w-14 h-14 rounded-2xl bg-[#F2E6E7] text-[#6E0D14] group-hover:bg-[#6E0D14] group-hover:text-white flex items-center justify-center mb-4 transition-colors">
                          <Upload className="w-6 h-6 stroke-[2]" />
                        </div>
                        <p className="text-[15px] font-bold text-[#1A1415] leading-snug max-w-[290px]">
                          Seret foto ke sini atau klik untuk memilih (JPG, PNG)
                        </p>
                        <input
                          type="file"
                          accept="image/*"
                          multiple
                          onChange={handleAddAttachment}
                          className="hidden"
                        />
                      </label>
                    ) : (
                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                        <AnimatePresence>
                          {state.attachments.map((item, idx) => (
                            <motion.div
                              key={`${item.id}-${idx}`}
                              initial={{ opacity: 0, scale: 0.94 }}
                              animate={{ opacity: 1, scale: 1 }}
                              exit={{ opacity: 0, scale: 0.9 }}
                              transition={{ duration: 0.18 }}
                              className="relative group rounded-2xl overflow-hidden border border-[#A38A8C] bg-[#F2E6E7]/30 aspect-square"
                            >
                              {/* eslint-disable-next-line @next/next/no-img-element */}
                              <img
                                src={item.url}
                                alt={item.name}
                                loading="lazy"
                                decoding="async"
                                className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                              />

                              {/* Hover overlay with zoom button */}
                              <div className="absolute inset-0 bg-[#1A1415]/55 opacity-80 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity flex items-center justify-center">
                                <button
                                  type="button"
                                  onClick={() => setPreviewIndex(idx)}
                                  aria-label={`Perbesar ${item.name}`}
                                  className="w-9 h-9 rounded-full bg-white hover:bg-[#F2E6E7] text-[#6E0D14] flex items-center justify-center transition-colors cursor-pointer"
                                >
                                  <ZoomIn className="w-4 h-4" />
                                </button>
                              </div>

                              {/* Index badge */}
                              <span className="absolute top-2 left-2 px-2 py-0.5 rounded-full bg-[#6E0D14] text-[10px] font-bold text-white">
                                #{idx + 1}
                              </span>

                              {/* Remove button */}
                              <button
                                type="button"
                                onClick={() => removeAttachment(item.id)}
                                aria-label={`Hapus ${item.name}`}
                                className="absolute top-2 right-2 w-8 h-8 sm:w-7 sm:h-7 rounded-full bg-[#6E0D14] hover:bg-[#7A0E16] text-white flex items-center justify-center transition-colors cursor-pointer"
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>

                              {/* File name caption */}
                              <div className="absolute bottom-0 inset-x-0 px-2.5 py-1.5 bg-[#1A1415]/75 pointer-events-none">
                                <span className="block text-[11px] font-medium text-white truncate">
                                  {item.name}
                                </span>
                              </div>
                            </motion.div>
                          ))}
                        </AnimatePresence>

                        {state.attachments.length < 5 && (
                          <label
                            onDragOver={handleDragOver}
                            onDragLeave={handleDragLeave}
                            onDrop={handleDrop}
                            className={`cursor-pointer border-2 border-dashed rounded-2xl aspect-square flex flex-col items-center justify-center gap-2 transition-colors group ${
                              isDragging
                                ? 'border-[#6E0D14] bg-[#F2E6E7]/60 text-[#6E0D14]'
                                : 'border-[#7A3B40]/70 hover:border-[#6E0D14] bg-white hover:bg-[#F2E6E7]/30 text-[#1A1415]'
                            }`}
                          >
                            <div className="w-10 h-10 rounded-xl bg-[#F2E6E7] group-hover:bg-[#6E0D14] text-[#6E0D14] group-hover:text-white flex items-center justify-center transition-colors">
                              <Upload className="w-5 h-5" />
                            </div>
                            <div className="text-center px-2">
                              <span className="block text-xs font-bold text-[#1A1415]">Tambah Foto</span>
                              <span className="block text-[10px] text-[#4A4243]">
                                Sisa {5 - state.attachments.length} slot
                              </span>
                            </div>
                            <input
                              type="file"
                              accept="image/*"
                              multiple
                              onChange={handleAddAttachment}
                              className="hidden"
                            />
                          </label>
                        )}
                      </div>
                    )}
                  </div>

                  {/* 5. TOMBOL AKSI */}
                  <div className="space-y-3 pt-2">
                    {/* Tombol Utama (Full-width) */}
                    <button
                      type="submit"
                      disabled={state.loading}
                      className="w-full min-h-[52px] flex items-center justify-center gap-2.5 px-6 py-3 rounded-2xl bg-[#6E0D14] hover:bg-[#7A0E16] active:bg-[#590A10] text-white text-[15px] font-bold transition-colors disabled:opacity-65 cursor-pointer"
                    >
                      {state.loading ? (
                        <>
                          <Loader2 className="w-4 h-4 animate-spin" />
                          <span>Mengirim Laporan...</span>
                        </>
                      ) : (
                        <>
                          <span>Kirim Laporan</span>
                          <Send className="w-4 h-4 stroke-[2]" />
                        </>
                      )}
                    </button>

                    {/* Baris Tombol Sekunder (2 kolom) */}
                    <div className="grid grid-cols-2 gap-3">
                      <button
                        type="button"
                        onClick={() => router.push('/')}
                        className="min-h-[48px] px-4 py-2.5 rounded-2xl border border-[#4A4243] bg-white hover:bg-[#F2E6E7]/40 text-[#1A1415] text-[15px] font-semibold transition-colors flex items-center justify-center cursor-pointer"
                      >
                        Batal
                      </button>
                      <button
                        type="button"
                        onClick={() => setIsClearConfirmOpen(true)}
                        disabled={state.loading || (!hasAnyInput && !hasSavedDraft)}
                        className="min-h-[48px] px-4 py-2.5 rounded-2xl border border-[#6E0D14] bg-white hover:bg-[#F2E6E7]/50 text-[#6E0D14] text-[15px] font-semibold transition-colors flex items-center justify-center gap-2 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                        title="Hapus seluruh isian formulir dan draf tersimpan"
                      >
                        <Trash2 className="w-4 h-4 stroke-[2]" />
                        <span>Hapus</span>
                      </button>
                    </div>
                  </div>
                </section>
              </form>

              {/* Divider tipis di bawah tombol aksi */}
              <hr className="border-0 border-t border-[#D6C7C8]" />

              {/* SECTION TIPS AGAR CEPAT DIPROSES */}
              <aside className="space-y-5">
                <div className="flex items-center gap-3.5">
                  <div className="w-11 h-11 rounded-2xl bg-[#F2E6E7] text-[#6E0D14] flex items-center justify-center shrink-0">
                    <Lightbulb className="w-5 h-5 stroke-[2]" />
                  </div>
                  <div>
                    <h4 className="text-[16px] font-bold text-[#1A1415] leading-snug">
                      Tips Agar Cepat Diproses
                    </h4>
                    <p className="text-xs text-[#4A4243] mt-0.5">
                      Panduan singkat pelaporan efektif
                    </p>
                  </div>
                </div>

                <ul className="space-y-3.5 text-[13.5px] text-[#4A4243] leading-relaxed">
                  <li className="flex items-start gap-3">
                    <span className="w-6 h-6 rounded-full bg-[#F2E6E7] text-[#6E0D14] font-bold text-xs flex items-center justify-center shrink-0 mt-0.5">
                      1
                    </span>
                    <span>
                      <strong className="font-bold text-[#1A1415]">Sebutkan lokasi spesifik</strong> seperti nama gedung, lantai, dan nomor ruangan.
                    </span>
                  </li>
                  <li className="flex items-start gap-3">
                    <span className="w-6 h-6 rounded-full bg-[#F2E6E7] text-[#6E0D14] font-bold text-xs flex items-center justify-center shrink-0 mt-0.5">
                      2
                    </span>
                    <span>
                      <strong className="font-bold text-[#1A1415]">Ambil foto yang jelas</strong> dengan pencahayaan cukup agar kerusakan mudah diidentifikasi.
                    </span>
                  </li>
                  <li className="flex items-start gap-3">
                    <span className="w-6 h-6 rounded-full bg-[#F2E6E7] text-[#6E0D14] font-bold text-xs flex items-center justify-center shrink-0 mt-0.5">
                      3
                    </span>
                    <span>
                      <strong className="font-bold text-[#1A1415]">Jelaskan dampak kendala</strong> (misal: mengganggu perkuliahan atau membahayakan pengguna).
                    </span>
                  </li>
                </ul>
              </aside>
            </div>
          </div>
        </main>

        {/* 6. Sticky Bottom Progress Bar */}
        <div className="sticky bottom-0 z-30 shrink-0 -mt-3 bg-white rounded-t-2xl border-t border-[#D6C7C8]/80 shadow-[0_-4px_20px_-4px_rgba(26,20,21,0.10)] px-5 pt-3.5 pb-[max(0.875rem,env(safe-area-inset-bottom))] sm:px-6">
          <div className="max-w-xl mx-auto space-y-3">
            <div className="flex items-center justify-between gap-2">
              <p className="text-[13px] sm:text-sm text-[#4A4243] truncate">
                <strong className="font-bold text-[#1A1415]">Kelengkapan Form</strong>{' '}
                <span>
                  ({completedCount} dari {checklist.length} bagian terisi)
                </span>
              </p>

              <span className="inline-flex items-center justify-center gap-1 min-w-[48px] px-3 py-1 rounded-full bg-[#6E0D14] text-white text-xs font-bold shrink-0">
                {isReadyToSubmit && <Check className="w-3 h-3 stroke-[3]" />}
                <span>{progressPercent}%</span>
              </span>
            </div>

            <div
              role="progressbar"
              aria-label="Kelengkapan formulir laporan"
              aria-valuenow={progressPercent}
              aria-valuemin={0}
              aria-valuemax={100}
              className="relative h-2 w-full rounded-full bg-[#E6E0E1]"
            >
              <div
                className="h-full rounded-full bg-[#6E0D14] transition-[width] duration-300 ease-out"
                style={{ width: `${progressPercent}%` }}
              />
              <span
                aria-hidden="true"
                className="absolute top-1/2 -translate-y-1/2 w-3.5 h-3.5 rounded-full bg-white border-[3px] border-[#6E0D14] transition-[left] duration-300 ease-out"
                style={{
                  left: `calc(${progressPercent}% - ${(progressPercent / 100) * 14}px)`,
                }}
              />
            </div>
          </div>
        </div>
      </div>

      {/* Clear Form Confirmation Popup Modal */}
      <AnimatePresence>
        {isClearConfirmOpen && (
          <motion.div
            key="clear-confirm-backdrop"
            role="dialog"
            aria-modal="true"
            aria-labelledby="clear-confirm-title"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            onClick={() => setIsClearConfirmOpen(false)}
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#1A1415]/55 backdrop-blur-xs"
          >
            <motion.div
              key="clear-confirm-card"
              initial={{ opacity: 0, scale: 0.94, y: 10 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 6 }}
              transition={{ duration: 0.2 }}
              onClick={(e) => e.stopPropagation()}
              className="relative w-full max-w-md max-h-[90dvh] overflow-y-auto rounded-3xl bg-white border border-[#A38A8C]"
            >
              <button
                type="button"
                onClick={() => setIsClearConfirmOpen(false)}
                aria-label="Tutup konfirmasi bersihkan form"
                className="absolute top-4 right-4 w-8 h-8 rounded-full text-[#4A4243] hover:text-[#6E0D14] hover:bg-[#F2E6E7] flex items-center justify-center transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>

              <div className="p-6 sm:p-7 text-center space-y-4">
                <div className="mx-auto w-14 h-14 rounded-2xl bg-[#F2E6E7] text-[#6E0D14] flex items-center justify-center">
                  <AlertTriangle className="w-7 h-7" />
                </div>

                <div className="space-y-1.5">
                  <h3
                    id="clear-confirm-title"
                    className="text-lg sm:text-xl font-bold text-[#1A1415]"
                  >
                    Bersihkan Seluruh Form?
                  </h3>
                  <p className="text-sm text-[#4A4243] leading-relaxed">
                    Seluruh isian laporan, lampiran foto, serta draf yang tersimpan otomatis akan dihapus untuk memulai laporan baru. Tindakan ini tidak dapat dibatalkan.
                  </p>
                </div>

                <div className="pt-2 flex flex-col-reverse sm:flex-row items-stretch sm:items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => setIsClearConfirmOpen(false)}
                    className="flex-1 min-h-[46px] px-4 py-2.5 rounded-2xl border border-[#4A4243] bg-white hover:bg-[#F2E6E7]/40 text-[#1A1415] text-sm font-semibold transition-colors cursor-pointer"
                  >
                    Batal
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleConfirmClearForm()}
                    className="flex-1 min-h-[46px] inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-2xl bg-[#6E0D14] hover:bg-[#7A0E16] text-white text-sm font-bold transition-colors cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                    <span>Ya, Clear Form</span>
                  </button>
                </div>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Success Popup Modal */}
      <AnimatePresence>
        {state.success && (
          <motion.div
            key="success-modal-backdrop"
            role="dialog"
            aria-modal="true"
            aria-labelledby="success-modal-title"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            onClick={() => clearSuccess()}
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#1A1415]/55 backdrop-blur-xs"
          >
            <motion.div
              key="success-modal-card"
              initial={{ opacity: 0, scale: 0.94, y: 10 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 6 }}
              transition={{ duration: 0.2 }}
              onClick={(e) => e.stopPropagation()}
              className="relative w-full max-w-md max-h-[90dvh] overflow-y-auto rounded-3xl bg-white border border-[#A38A8C]"
            >
              <button
                type="button"
                onClick={() => clearSuccess()}
                aria-label="Tutup popup notifikasi"
                className="absolute top-4 right-4 w-8 h-8 rounded-full text-[#4A4243] hover:text-[#6E0D14] hover:bg-[#F2E6E7] flex items-center justify-center transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>

              <div className="p-6 sm:p-7 text-center space-y-4">
                <div className="mx-auto w-14 h-14 rounded-2xl bg-[#F2E6E7] text-[#6E0D14] flex items-center justify-center">
                  <CheckCircle2 className="w-7 h-7" />
                </div>

                <div className="space-y-1.5">
                  <h3
                    id="success-modal-title"
                    className="text-lg sm:text-xl font-bold text-[#1A1415]"
                  >
                    Laporan Berhasil Terkirim!
                  </h3>
                  <p className="text-sm text-[#4A4243] leading-relaxed">
                    {state.success}
                  </p>
                </div>

                <div className="pt-2 flex flex-col-reverse sm:flex-row items-stretch sm:items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => clearSuccess()}
                    className="flex-1 min-h-[46px] px-4 py-2.5 rounded-2xl border border-[#4A4243] bg-white hover:bg-[#F2E6E7]/40 text-[#1A1415] text-sm font-semibold transition-colors cursor-pointer"
                  >
                    Tutup
                  </button>
                  <Link
                    href="/lihat-status"
                    onClick={() => clearSuccess()}
                    className="flex-1 min-h-[46px] inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-2xl bg-[#6E0D14] hover:bg-[#7A0E16] text-white text-sm font-bold transition-colors"
                  >
                    <span>Pantau Status</span>
                    <ArrowRight className="w-4 h-4" />
                  </Link>
                </div>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Lightbox Image Preview Modal */}
      <ImagePreviewModal
        images={previewImages}
        activeIndex={previewIndex}
        onClose={() => setPreviewIndex(null)}
        onChangeIndex={setPreviewIndex}
        titlePrefix="Pratinjau Lampiran"
      />
    </div>
  );
}