"use client";

import { FormEvent, MouseEvent, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  ArrowLeft,
  BadgeCheck,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Lock,
  LogOut,
  Mail,
  Pencil,
  Save,
  Send,
  ShieldCheck,
  Tags,
  UserRound,
  X,
} from "lucide-react";
import { authApi, UserSession } from "@/lib/api";
import { getCurrentAuthUser, updateAuthSessionUser } from "@/lib/auth";
import { getAdminHomeRoute, isReadOnlyAdmin } from "@/lib/admin-positions";

type ValidatedAdminSavePlan = {
  namaChanged: boolean;
  trimmedNama: string;
  emailChanged: boolean;
  emailCode: string;
  wantsPasswordChange: boolean;
};

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const OTP_CODE_REGEX = /^\d{6}$/;
const MIN_ADMIN_PASSWORD_LENGTH = 12;

export default function AdminAccountPage() {
  const router = useRouter();
  const [user, setUser] = useState<UserSession | null>(() => getCurrentAuthUser("admin"));
  const [isLoggingOut, setIsLoggingOut] = useState(false);

  // Mode baca (default) vs mode edit in-place
  const [isEditing, setIsEditing] = useState(false);
  const isEditingRef = useRef(false);

  // State field profil yang dapat diedit
  const [nama, setNama] = useState<string>(() => getCurrentAuthUser("admin")?.nama || "");
  const [email, setEmail] = useState<string>(() => getCurrentAuthUser("admin")?.email || "");

  // State verifikasi OTP perubahan email (hanya aktif jika alamat email diubah di mode edit)
  const [emailCode, setEmailCode] = useState("");
  const [emailCodeSentFor, setEmailCodeSentFor] = useState<string | null>(null);
  const [emailCodeInfo, setEmailCodeInfo] = useState("");
  const [emailCodeError, setEmailCodeError] = useState("");
  const [isSendingEmailCode, setIsSendingEmailCode] = useState(false);

  // State field kata sandi (opsional saat mode edit)
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [passwordConfirmation, setPasswordConfirmation] = useState("");
  const [showCurrentPassword, setShowCurrentPassword] = useState(false);
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  // State notifikasi & penyimpanan
  const [successMessage, setSuccessMessage] = useState("");
  const [errorMessage, setErrorMessage] = useState("");
  const [isSaving, setIsSaving] = useState(false);

  // State popup konfirmasi simpan
  const [isConfirmOpen, setIsConfirmOpen] = useState(false);

  const cardTopRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    isEditingRef.current = isEditing;
  }, [isEditing]);

  // Sinkronisasi profil admin terbaru dari server saat halaman dimuat
  useEffect(() => {
    let active = true;
    authApi.getAdminSession().then((res) => {
      if (active && res.status === "success" && res.user) {
        setUser(res.user);
        if (!isEditingRef.current) {
          setNama(res.user.nama || "");
          setEmail(res.user.email || "");
        }
      }
    });
    return () => {
      active = false;
    };
  }, []);

  // Tutup modal konfirmasi dengan tombol Escape (kecuali saat sedang menyimpan)
  useEffect(() => {
    if (!isConfirmOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !isSaving) {
        setIsConfirmOpen(false);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isConfirmOpen, isSaving]);

  const scrollFeedbackIntoView = () => {
    cardTopRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  };

  const resetPasswordFields = () => {
    setCurrentPassword("");
    setNewPassword("");
    setPasswordConfirmation("");
    setShowCurrentPassword(false);
    setShowNewPassword(false);
    setShowConfirmPassword(false);
  };

  const resetEmailVerificationState = () => {
    setEmailCode("");
    setEmailCodeSentFor(null);
    setEmailCodeInfo("");
    setEmailCodeError("");
  };

  const handleEnterEditMode = (event: MouseEvent<HTMLButtonElement>) => {
    event.preventDefault();
    setSuccessMessage("");
    setErrorMessage("");
    setNama(user?.nama || "");
    setEmail(user?.email || "");
    resetEmailVerificationState();
    resetPasswordFields();
    setIsEditing(true);
  };

  const handleCancelEdit = () => {
    if (isSaving || isSendingEmailCode) return;
    setNama(user?.nama || "");
    setEmail(user?.email || "");
    resetEmailVerificationState();
    resetPasswordFields();
    setErrorMessage("");
    setSuccessMessage("");
    setIsConfirmOpen(false);
    setIsEditing(false);
  };

  const handleEmailChange = (value: string) => {
    setEmail(value);
    const normalized = value.trim().toLowerCase();
    if (emailCodeSentFor && normalized !== emailCodeSentFor) {
      resetEmailVerificationState();
    } else if (emailCodeError) {
      setEmailCodeError("");
    }
  };

  const handleRequestEmailCode = async () => {
    if (isSendingEmailCode || isSaving) return;

    const trimmedEmail = email.trim().toLowerCase();
    const currentEmail = (user?.email || "").trim().toLowerCase();

    setEmailCodeError("");
    setEmailCodeInfo("");
    setErrorMessage("");
    setSuccessMessage("");

    if (!trimmedEmail) {
      setEmailCodeError("Alamat email baru wajib diisi.");
      return;
    }

    if (!EMAIL_REGEX.test(trimmedEmail)) {
      setEmailCodeError("Format alamat email tidak valid.");
      return;
    }

    if (trimmedEmail === currentEmail) {
      setEmailCodeError("Alamat email baru sama dengan email yang sedang digunakan.");
      return;
    }

    setIsSendingEmailCode(true);
    try {
      const result = await authApi.requestAdminEmailChange(trimmedEmail);
      if (result.status === "success") {
        setEmailCodeSentFor(trimmedEmail);
        setEmailCode("");
        setEmailCodeInfo(
          result.message || "Kode verifikasi 6 digit telah dikirim.",
        );
      } else {
        setEmailCodeError(result.message || "Kode verifikasi tidak dapat dikirim.");
      }
    } finally {
      setIsSendingEmailCode(false);
    }
  };

  const validatePendingChanges = ():
    | { ok: true; plan: ValidatedAdminSavePlan }
    | { ok: false; error: string } => {
    const trimmedNama = nama.trim();
    const trimmedEmail = email.trim().toLowerCase();
    const trimmedEmailCode = emailCode.trim();

    const currentNama = (user?.nama || "").trim();
    const currentEmail = (user?.email || "").trim().toLowerCase();

    const namaChanged = trimmedNama !== currentNama;
    const emailChanged = trimmedEmail !== currentEmail;

    if (namaChanged || currentNama) {
      if (!trimmedNama) {
        return { ok: false, error: "Nama lengkap wajib diisi." };
      }
      if (trimmedNama.length > 255) {
        return { ok: false, error: "Nama lengkap maksimal 255 karakter." };
      }
    }

    if (emailChanged || currentEmail) {
      if (!trimmedEmail) {
        return { ok: false, error: "Alamat email wajib diisi." };
      }
      if (!EMAIL_REGEX.test(trimmedEmail)) {
        return { ok: false, error: "Format alamat email tidak valid." };
      }
    }

    if (emailChanged) {
      if (emailCodeSentFor !== trimmedEmail) {
        return {
          ok: false,
          error: "Kirim kode verifikasi terlebih dahulu untuk mengubah alamat email.",
        };
      }
      if (!OTP_CODE_REGEX.test(trimmedEmailCode)) {
        return {
          ok: false,
          error: "Masukkan kode verifikasi 6 digit yang telah dikirim ke email Anda.",
        };
      }
    }

    const wantsPasswordChange = Boolean(
      currentPassword || newPassword || passwordConfirmation,
    );

    if (wantsPasswordChange) {
      if (!currentPassword) {
        return {
          ok: false,
          error: "Kata sandi saat ini wajib diisi untuk mengganti kata sandi.",
        };
      }

      if (newPassword.length < MIN_ADMIN_PASSWORD_LENGTH) {
        return {
          ok: false,
          error: `Kata sandi baru minimal ${MIN_ADMIN_PASSWORD_LENGTH} karakter.`,
        };
      }

      if (newPassword !== passwordConfirmation) {
        return { ok: false, error: "Konfirmasi kata sandi baru tidak cocok." };
      }

      if (currentPassword === newPassword) {
        return {
          ok: false,
          error: "Kata sandi baru harus berbeda dengan kata sandi saat ini.",
        };
      }
    }

    if (!namaChanged && !emailChanged && !wantsPasswordChange) {
      return { ok: false, error: "Tidak ada perubahan data yang dilakukan." };
    }

    return {
      ok: true,
      plan: {
        namaChanged,
        trimmedNama,
        emailChanged,
        emailCode: trimmedEmailCode,
        wantsPasswordChange,
      },
    };
  };

  // Klik tombol Simpan -> validasi lalu buka popup konfirmasi
  const handleFormSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!isEditing || isSaving || isSendingEmailCode) return;

    setErrorMessage("");
    setSuccessMessage("");

    const validation = validatePendingChanges();
    if (!validation.ok) {
      setErrorMessage(validation.error);
      scrollFeedbackIntoView();
      return;
    }

    setIsConfirmOpen(true);
  };

  // Eksekusi simpan ke database setelah pengguna menekan "Yakin"
  const executeSaveChanges = async () => {
    if (isSaving) return;

    const validation = validatePendingChanges();
    if (!validation.ok) {
      setIsConfirmOpen(false);
      setErrorMessage(validation.error);
      scrollFeedbackIntoView();
      return;
    }

    const {
      namaChanged,
      trimmedNama,
      emailChanged,
      emailCode: validEmailCode,
      wantsPasswordChange,
    } = validation.plan;

    setIsSaving(true);
    setErrorMessage("");
    setSuccessMessage("");

    let latestUser = user;
    const savedParts: string[] = [];

    const formatPartialError = (failedLabel: string, reason: string) => {
      if (savedParts.length === 0) return reason;
      const savedText = savedParts.join(" dan ");
      const capitalizedSaved =
        savedText.charAt(0).toUpperCase() + savedText.slice(1);
      return `${capitalizedSaved} berhasil disimpan, namun ${failedLabel} gagal diperbarui: ${reason}`;
    };

    try {
      if (namaChanged) {
        const profileResult = await authApi.updateAdminProfile({
          nama: trimmedNama,
        });

        if (profileResult.status !== "success" || !profileResult.user) {
          setIsConfirmOpen(false);
          setErrorMessage(
            profileResult.message || "Gagal menyimpan perubahan data profil admin.",
          );
          scrollFeedbackIntoView();
          return;
        }

        latestUser = profileResult.user;
        setUser(latestUser);
        setNama(latestUser.nama || "");
        await updateAuthSessionUser(latestUser, true);
        savedParts.push("nama profil");
      }

      if (emailChanged) {
        const emailResult = await authApi.confirmAdminEmailChange(validEmailCode);

        if (emailResult.status !== "success" || !emailResult.email) {
          setIsConfirmOpen(false);
          const reason =
            emailResult.message || "Alamat email admin tidak dapat diperbarui.";
          setErrorMessage(formatPartialError("alamat email", reason));
          scrollFeedbackIntoView();
          return;
        }

        if (latestUser) {
          latestUser = { ...latestUser, email: emailResult.email };
          setUser(latestUser);
          await updateAuthSessionUser(latestUser, true);
        }
        setEmail(emailResult.email);
        resetEmailVerificationState();
        savedParts.push("alamat email");
      }

      if (wantsPasswordChange) {
        const passwordResult = await authApi.changeAdminPassword({
          current_password: currentPassword,
          password: newPassword,
          password_confirmation: passwordConfirmation,
        });

        if (passwordResult.status !== "success") {
          setIsConfirmOpen(false);
          const reason =
            passwordResult.message || "Kata sandi tidak dapat diubah.";
          setErrorMessage(formatPartialError("kata sandi", reason));
          scrollFeedbackIntoView();
          return;
        }

        resetPasswordFields();
      }

      setIsConfirmOpen(false);
      setIsEditing(false);

      const hasProfileChanges = namaChanged || emailChanged;
      if (hasProfileChanges && wantsPasswordChange) {
        setSuccessMessage("Data profil dan kata sandi berhasil diperbarui.");
      } else if (wantsPasswordChange) {
        setSuccessMessage("Kata sandi berhasil diperbarui.");
      } else if (emailChanged && !namaChanged) {
        setSuccessMessage("Alamat email admin berhasil diperbarui.");
      } else {
        setSuccessMessage("Perubahan data profil admin berhasil disimpan.");
      }
      scrollFeedbackIntoView();
    } finally {
      setIsSaving(false);
    }
  };

  const trimmedEmail = email.trim().toLowerCase();
  const currentEmail = (user?.email || "").trim().toLowerCase();
  const isEmailModified = trimmedEmail !== currentEmail;
  const isEmailCodeReady =
    Boolean(emailCodeSentFor) && emailCodeSentFor === trimmedEmail;

  const readOnly = isReadOnlyAdmin(user);
  const backHref = getAdminHomeRoute(user);
  const backLabel = readOnly
    ? "Kembali ke Prioritas"
    : "Kembali ke Dashboard";

  const handleLogout = async () => {
    if (isLoggingOut) return;
    setIsLoggingOut(true);
    try {
      await authApi.adminLogout();
      router.replace("/admin/login");
    } finally {
      setIsLoggingOut(false);
    }
  };

  return (
    <div className="flex-1 w-full bg-[#F8F9FA] text-slate-800 flex flex-col font-sans antialiased">
      <main className="mx-auto w-full max-w-3xl px-3 py-4 pb-[max(2rem,env(safe-area-inset-bottom))] sm:px-6 sm:py-8">
        <div className="mb-4 sm:mb-5 flex items-center justify-between gap-2">
          <Link
            href={backHref}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 sm:px-3.5 sm:py-2 text-xs font-semibold text-slate-700 shadow-2xs transition hover:border-[#7A0C0C]/30 hover:text-[#7A0C0C]"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            {backLabel}
          </Link>
        </div>

        {/* Satu Card Utama: Identitas Akun, Kontak, & Keamanan (Mode Lihat & Mode Edit In-Place) */}
        <section
          ref={cardTopRef}
          className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs"
        >
          {/* Header Card */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 bg-white px-4 py-4 sm:px-7 sm:py-5">
            <div className="flex items-center gap-3 min-w-0">
              <div className="grid h-10 w-10 sm:h-11 sm:w-11 shrink-0 place-items-center rounded-xl bg-[#7A0C0C]/10 text-[#7A0C0C]">
                <UserRound className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <h1 className="text-base sm:text-lg font-bold text-slate-900 truncate">
                  Profil Admin
                </h1>
              </div>
            </div>

            {isEditing && (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-200 bg-amber-50 px-3 py-1 text-[11px] font-semibold text-amber-800 shrink-0">
                <Pencil className="h-3 w-3" />
                Mode Edit
              </span>
            )}
          </div>

          <form onSubmit={handleFormSubmit} noValidate>
            <div className="space-y-5 sm:space-y-6 px-4 py-4 sm:px-7 sm:py-6">
              {/* Notifikasi Sukses / Kesalahan */}
              {successMessage && (
                <div
                  role="status"
                  className="flex items-start gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50 p-3 sm:p-3.5 text-xs sm:text-sm text-emerald-800"
                >
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                  <span>{successMessage}</span>
                </div>
              )}

              {errorMessage && (
                <div
                  role="alert"
                  className="flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 p-3 sm:p-3.5 text-xs sm:text-sm text-rose-800"
                >
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
                  <span>{errorMessage}</span>
                </div>
              )}

              {/* Kelompok 1: Identitas Akun */}
              <div>
                <div className="mb-3 flex items-center gap-2">
                  <BadgeCheck className="h-4 w-4 text-[#7A0C0C]" />
                  <h2 className="text-xs sm:text-sm font-bold uppercase tracking-wider text-slate-500">
                    Identitas Akun
                  </h2>
                </div>

                <div className="grid gap-3.5 sm:gap-4 sm:grid-cols-2">
                  {/* Username - Selalu Permanen (Read-Only) */}
                  <div>
                    <div className="mb-1.5 flex items-center justify-between gap-2">
                      <span className="block text-xs sm:text-sm font-medium text-slate-700">
                        Username
                      </span>
                      {isEditing && (
                        <span className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-500">
                          <Lock className="h-2.5 w-2.5" />
                          Permanen
                        </span>
                      )}
                    </div>
                    <div
                      aria-readonly="true"
                      className={`flex min-h-[42px] sm:min-h-[44px] items-center justify-between gap-2 rounded-xl border px-3.5 py-2 text-xs sm:text-sm font-medium break-all ${
                        isEditing
                          ? "border-slate-200 bg-slate-100/80 text-slate-500 cursor-not-allowed select-all"
                          : "border-slate-200/80 bg-slate-50/80 text-slate-900"
                      }`}
                    >
                      <span>{user?.username || "—"}</span>
                      {isEditing && (
                        <Lock
                          className="h-3.5 w-3.5 shrink-0 text-slate-400"
                          aria-hidden="true"
                        />
                      )}
                    </div>
                  </div>

                  {/* Jabatan - Permanen (Read-Only) */}
                  <div>
                    <div className="mb-1.5 flex items-center justify-between gap-2">
                      <span className="block text-xs sm:text-sm font-medium text-slate-700">
                        Jabatan
                      </span>
                      {isEditing && (
                        <span className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-500">
                          <Lock className="h-2.5 w-2.5" />
                          Permanen
                        </span>
                      )}
                    </div>
                    <div
                      aria-readonly="true"
                      className={`flex min-h-[42px] sm:min-h-[44px] items-center justify-between gap-2 rounded-xl border px-3.5 py-2 text-xs sm:text-sm font-medium ${
                        isEditing
                          ? "border-slate-200 bg-slate-100/80 text-slate-500 cursor-not-allowed"
                          : "border-slate-200/80 bg-slate-50/80 text-slate-900"
                      }`}
                    >
                      <span>{user?.jabatan_label || user?.role_detail || "—"}</span>
                      {isEditing && (
                        <Lock
                          className="h-3.5 w-3.5 shrink-0 text-slate-400"
                          aria-hidden="true"
                        />
                      )}
                    </div>
                  </div>

                  {/* Nama Lengkap - In-place editable */}
                  <div className="sm:col-span-2">
                    {isEditing ? (
                      <>
                        <label
                          htmlFor="admin-nama"
                          className="mb-1.5 block text-xs sm:text-sm font-medium text-slate-700"
                        >
                          Nama Lengkap
                        </label>
                        <div className="relative">
                          <UserRound className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                          <input
                            id="admin-nama"
                            type="text"
                            autoComplete="name"
                            required
                            maxLength={255}
                            placeholder="Masukkan nama lengkap"
                            value={nama}
                            onChange={(e) => setNama(e.target.value)}
                            disabled={isSaving}
                            className="h-[42px] sm:h-11 w-full rounded-xl border border-slate-300 bg-white pl-10 pr-3.5 text-xs sm:text-sm text-slate-900 outline-none transition focus:border-[#7A0C0C] focus:ring-2 focus:ring-[#7A0C0C]/15 disabled:bg-slate-50"
                          />
                        </div>
                      </>
                    ) : (
                      <>
                        <span className="mb-1.5 block text-xs sm:text-sm font-medium text-slate-700">
                          Nama Lengkap
                        </span>
                        <div className="flex min-h-[42px] sm:min-h-[44px] items-center gap-2.5 rounded-xl border border-slate-200/80 bg-slate-50/80 px-3.5 py-2 text-xs sm:text-sm font-medium text-slate-900 break-words">
                          <UserRound className="h-4 w-4 shrink-0 text-slate-400" />
                          <span>{user?.nama || "—"}</span>
                        </div>
                      </>
                    )}
                  </div>
                </div>
              </div>

              {/* Divider */}
              <hr className="border-slate-100" />

              {/* Kelompok 2: Informasi Kontak */}
              <div>
                <div className="mb-3 flex items-center gap-2">
                  <Mail className="h-4 w-4 text-[#7A0C0C]" />
                  <h2 className="text-xs sm:text-sm font-bold uppercase tracking-wider text-slate-500">
                    Informasi Kontak
                  </h2>
                </div>

                <div className="space-y-3.5">
                  {/* Alamat Email - In-place editable */}
                  <div>
                    {isEditing ? (
                      <>
                        <label
                          htmlFor="admin-email"
                          className="mb-1.5 block text-xs sm:text-sm font-medium text-slate-700"
                        >
                          Alamat Email
                        </label>
                        <div className="relative">
                          <Mail className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                          <input
                            id="admin-email"
                            type="email"
                            autoComplete="email"
                            placeholder="admin@usd.ac.id"
                            value={email}
                            onChange={(e) => handleEmailChange(e.target.value)}
                            disabled={isSaving || isSendingEmailCode}
                            className="h-[42px] sm:h-11 w-full rounded-xl border border-slate-300 bg-white pl-10 pr-3.5 text-xs sm:text-sm text-slate-900 outline-none transition focus:border-[#7A0C0C] focus:ring-2 focus:ring-[#7A0C0C]/15 disabled:bg-slate-50"
                          />
                        </div>

                        {/* Verifikasi OTP muncul otomatis hanya saat alamat email diubah */}
                        {isEmailModified && (
                          <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50/80 p-3.5 sm:p-4 space-y-3">
                            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
                              <p className="text-xs text-slate-600 leading-relaxed">
                                {user?.email
                                  ? `Perubahan email memerlukan kode verifikasi 6 digit yang dikirim ke email saat ini (${user.email}).`
                                  : "Akun ini belum memiliki email. Kode verifikasi 6 digit akan dikirim ke alamat email baru Anda."}
                              </p>
                              <button
                                type="button"
                                onClick={handleRequestEmailCode}
                                disabled={isSendingEmailCode || isSaving}
                                className="inline-flex min-h-[38px] shrink-0 items-center justify-center gap-1.5 rounded-xl border border-[#7A0C0C]/25 bg-white px-3.5 py-1.5 text-xs font-semibold text-[#7A0C0C] transition hover:bg-[#7A0C0C]/5 disabled:opacity-60 cursor-pointer"
                              >
                                {isSendingEmailCode ? (
                                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                ) : (
                                  <Send className="h-3.5 w-3.5" />
                                )}
                                {isSendingEmailCode
                                  ? "Mengirim..."
                                  : isEmailCodeReady
                                    ? "Kirim Ulang Kode"
                                    : "Kirim Kode Verifikasi"}
                              </button>
                            </div>

                            {emailCodeError && (
                              <div
                                role="alert"
                                className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800"
                              >
                                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-600" />
                                <span>{emailCodeError}</span>
                              </div>
                            )}

                            {isEmailCodeReady && (
                              <div className="space-y-2.5 pt-1 border-t border-slate-200/80">
                                {emailCodeInfo && (
                                  <div
                                    role="status"
                                    className="flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800"
                                  >
                                    <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" />
                                    <span>{emailCodeInfo}</span>
                                  </div>
                                )}

                                <div>
                                  <label
                                    htmlFor="admin-email-code"
                                    className="mb-1.5 block text-xs font-medium text-slate-700"
                                  >
                                    Kode Verifikasi 6 Digit
                                  </label>
                                  <input
                                    id="admin-email-code"
                                    type="text"
                                    inputMode="numeric"
                                    autoComplete="one-time-code"
                                    maxLength={6}
                                    placeholder="Contoh: 123456"
                                    value={emailCode}
                                    onChange={(e) =>
                                      setEmailCode(
                                        e.target.value.replace(/\D/g, "").slice(0, 6),
                                      )
                                    }
                                    disabled={isSaving}
                                    className="h-[42px] sm:h-11 w-full rounded-xl border border-slate-300 bg-white px-3.5 text-xs sm:text-sm tracking-widest text-slate-900 outline-none transition focus:border-[#7A0C0C] focus:ring-2 focus:ring-[#7A0C0C]/15 disabled:bg-slate-50"
                                  />
                                  <p className="mt-1.5 text-[11px] text-slate-500">
                                    Kode berlaku 10 menit. Masukkan kode lalu klik tombol Simpan di bawah.
                                  </p>
                                </div>
                              </div>
                            )}
                          </div>
                        )}
                      </>
                    ) : (
                      <>
                        <span className="mb-1.5 block text-xs sm:text-sm font-medium text-slate-700">
                          Alamat Email
                        </span>
                        <div className="flex min-h-[42px] sm:min-h-[44px] items-center gap-2.5 rounded-xl border border-slate-200/80 bg-slate-50/80 px-3.5 py-2 text-xs sm:text-sm font-medium text-slate-900 break-all">
                          <Mail className="h-4 w-4 shrink-0 text-slate-400" />
                          <span>{user?.email || "Belum diisi"}</span>
                        </div>
                      </>
                    )}
                  </div>
                </div>
              </div>

              {/* Divider */}
              <hr className="border-slate-100" />

              {/* Kelompok 3: Keamanan Akun (Kata Sandi) */}
              <div>
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <ShieldCheck className="h-4 w-4 text-[#7A0C0C]" />
                    <h2 className="text-xs sm:text-sm font-bold uppercase tracking-wider text-slate-500">
                      Keamanan Akun
                    </h2>
                  </div>
                  {isEditing && (
                    <span className="text-[11px] text-slate-400">
                      Opsional, kosongkan jika tidak ingin mengubah kata sandi
                    </span>
                  )}
                </div>

                {isEditing ? (
                  <div className="space-y-3.5 sm:space-y-4">
                    <div>
                      <label
                        htmlFor="current-password"
                        className="mb-1.5 block text-xs sm:text-sm font-medium text-slate-700"
                      >
                        Kata Sandi Saat Ini
                      </label>
                      <div className="relative">
                        <KeyRound className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                        <input
                          id="current-password"
                          type={showCurrentPassword ? "text" : "password"}
                          autoComplete="current-password"
                          placeholder="Masukkan kata sandi saat ini"
                          value={currentPassword}
                          onChange={(e) => setCurrentPassword(e.target.value)}
                          disabled={isSaving}
                          className="h-[42px] sm:h-11 w-full rounded-xl border border-slate-300 bg-white pl-10 pr-11 text-xs sm:text-sm text-slate-900 outline-none transition focus:border-[#7A0C0C] focus:ring-2 focus:ring-[#7A0C0C]/15 disabled:bg-slate-50"
                        />
                        <button
                          type="button"
                          onClick={() => setShowCurrentPassword((prev) => !prev)}
                          className="absolute right-1.5 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-lg text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
                          aria-label={
                            showCurrentPassword
                              ? "Sembunyikan kata sandi saat ini"
                              : "Tampilkan kata sandi saat ini"
                          }
                        >
                          {showCurrentPassword ? (
                            <EyeOff className="h-4 w-4" />
                          ) : (
                            <Eye className="h-4 w-4" />
                          )}
                        </button>
                      </div>
                    </div>

                    <div className="grid gap-3.5 sm:gap-4 sm:grid-cols-2">
                      <div>
                        <label
                          htmlFor="new-password"
                          className="mb-1.5 block text-xs sm:text-sm font-medium text-slate-700"
                        >
                          Kata Sandi Baru
                        </label>
                        <div className="relative">
                          <input
                            id="new-password"
                            type={showNewPassword ? "text" : "password"}
                            autoComplete="new-password"
                            minLength={MIN_ADMIN_PASSWORD_LENGTH}
                            placeholder={`Minimal ${MIN_ADMIN_PASSWORD_LENGTH} karakter`}
                            value={newPassword}
                            onChange={(e) => setNewPassword(e.target.value)}
                            disabled={isSaving}
                            className="h-[42px] sm:h-11 w-full rounded-xl border border-slate-300 bg-white pl-3.5 pr-11 text-xs sm:text-sm text-slate-900 outline-none transition focus:border-[#7A0C0C] focus:ring-2 focus:ring-[#7A0C0C]/15 disabled:bg-slate-50"
                          />
                          <button
                            type="button"
                            onClick={() => setShowNewPassword((prev) => !prev)}
                            className="absolute right-1.5 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-lg text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
                            aria-label={
                              showNewPassword
                                ? "Sembunyikan kata sandi baru"
                                : "Tampilkan kata sandi baru"
                            }
                          >
                            {showNewPassword ? (
                              <EyeOff className="h-4 w-4" />
                            ) : (
                              <Eye className="h-4 w-4" />
                            )}
                          </button>
                        </div>
                      </div>

                      <div>
                        <label
                          htmlFor="confirm-password"
                          className="mb-1.5 block text-xs sm:text-sm font-medium text-slate-700"
                        >
                          Konfirmasi Kata Sandi Baru
                        </label>
                        <div className="relative">
                          <input
                            id="confirm-password"
                            type={showConfirmPassword ? "text" : "password"}
                            autoComplete="new-password"
                            minLength={MIN_ADMIN_PASSWORD_LENGTH}
                            placeholder="Ulangi kata sandi baru"
                            value={passwordConfirmation}
                            onChange={(e) => setPasswordConfirmation(e.target.value)}
                            disabled={isSaving}
                            className="h-[42px] sm:h-11 w-full rounded-xl border border-slate-300 bg-white pl-3.5 pr-11 text-xs sm:text-sm text-slate-900 outline-none transition focus:border-[#7A0C0C] focus:ring-2 focus:ring-[#7A0C0C]/15 disabled:bg-slate-50"
                          />
                          <button
                            type="button"
                            onClick={() => setShowConfirmPassword((prev) => !prev)}
                            className="absolute right-1.5 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-lg text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
                            aria-label={
                              showConfirmPassword
                                ? "Sembunyikan konfirmasi kata sandi baru"
                                : "Tampilkan konfirmasi kata sandi baru"
                            }
                          >
                            {showConfirmPassword ? (
                              <EyeOff className="h-4 w-4" />
                            ) : (
                              <Eye className="h-4 w-4" />
                            )}
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div>
                    <span className="mb-1.5 block text-xs sm:text-sm font-medium text-slate-700">
                      Kata Sandi
                    </span>
                    <div className="flex min-h-[42px] sm:min-h-[44px] items-center justify-between gap-2 rounded-xl border border-slate-200/80 bg-slate-50/80 px-3.5 py-2 text-xs sm:text-sm text-slate-900">
                      <div className="flex items-center gap-2.5">
                        <KeyRound className="h-4 w-4 shrink-0 text-slate-400" />
                        <span className="tracking-widest font-semibold text-slate-700">
                          ••••••••
                        </span>
                      </div>
                      <span className="text-[11px] font-medium text-slate-400">
                        Terenkripsi
                      </span>
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* Footer Aksi Card Utama */}
            <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-between gap-2.5 border-t border-slate-100 bg-slate-50/70 px-4 py-3.5 sm:px-7 sm:py-4">
              <p className="text-[11px] sm:text-xs text-slate-500">
                {isEditing
                  ? "Username dan jabatan bersifat permanen."
                  : "Klik Ubah Data untuk memperbarui profil atau kata sandi Anda."}
              </p>

              <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center gap-2 sm:gap-2.5 shrink-0">
                {isEditing ? (
                  <>
                    <button
                      key="btn-cancel-edit"
                      type="button"
                      onClick={handleCancelEdit}
                      disabled={isSaving || isSendingEmailCode}
                      className="inline-flex min-h-[42px] items-center justify-center rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs sm:text-sm font-semibold text-slate-700 transition hover:bg-slate-50 disabled:opacity-60 cursor-pointer"
                    >
                      Batal
                    </button>
                    <button
                      key="btn-save-profile"
                      type="submit"
                      disabled={isSaving || isSendingEmailCode}
                      className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-xl bg-[#7A0C0C] px-5 py-2 text-xs sm:text-sm font-semibold text-white transition hover:bg-[#650909] disabled:opacity-60 cursor-pointer"
                    >
                      {isSaving ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <Save className="h-4 w-4" />
                      )}
                      {isSaving ? "Menyimpan..." : "Simpan"}
                    </button>
                  </>
                ) : (
                  <button
                    key="btn-enter-edit"
                    type="button"
                    onClick={handleEnterEditMode}
                    className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-xl bg-[#7A0C0C] px-5 py-2 text-xs sm:text-sm font-semibold text-white transition hover:bg-[#650909] cursor-pointer"
                  >
                    <Pencil className="h-4 w-4" />
                    Ubah Data
                  </button>
                )}
              </div>
            </div>
          </form>
        </section>

        {/* Aksi Tambahan: Kata Kunci Keparahan & Keluar Akun */}
        <section
          aria-label="Aksi Akun Admin"
          className={`mt-4 sm:mt-5 flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 rounded-2xl border border-slate-200 bg-white px-4 py-3.5 sm:px-7 sm:py-4 shadow-xs ${
            readOnly ? "sm:justify-end" : "sm:justify-between"
          }`}
        >
          {!readOnly && (
            <Link
              href="/admin/kata-kunci"
              className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs sm:text-sm font-semibold text-slate-700 transition hover:border-[#7A0C0C]/40 hover:bg-[#7A0C0C]/5 hover:text-[#7A0C0C] cursor-pointer"
            >
              <Tags className="h-4 w-4" />
              <span>Kata Kunci Keparahan</span>
            </Link>
          )}

          <button
            type="button"
            onClick={() => void handleLogout()}
            disabled={isLoggingOut || isSaving}
            className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-5 py-2 text-xs sm:text-sm font-semibold text-rose-700 transition hover:bg-rose-100 hover:border-rose-300 disabled:opacity-60 cursor-pointer"
          >
            {isLoggingOut ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <LogOut className="h-4 w-4" />
            )}
            <span>{isLoggingOut ? "Keluar..." : "Keluar Akun"}</span>
          </button>
        </section>
      </main>

      {/* Popup / Modal Konfirmasi Simpan Perubahan */}
      {isConfirmOpen && (
        <div
          onClick={() => {
            if (!isSaving) setIsConfirmOpen(false);
          }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-3 sm:p-4 backdrop-blur-xs"
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="confirm-modal-title"
          aria-describedby="confirm-modal-desc"
        >
          <div
            onClick={(event) => event.stopPropagation()}
            className="w-full max-w-sm sm:max-w-md max-h-[90dvh] overflow-y-auto rounded-2xl border border-slate-200 bg-white shadow-xl"
          >
            <div className="flex items-center justify-between gap-2 border-b border-slate-100 px-4 py-3.5 sm:px-5 sm:py-4">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-amber-100 text-amber-700">
                  <AlertTriangle className="h-4 w-4 sm:h-5 sm:w-5" />
                </div>
                <h3
                  id="confirm-modal-title"
                  className="text-sm sm:text-base font-bold text-slate-900 leading-snug"
                >
                  Konfirmasi Simpan Perubahan
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setIsConfirmOpen(false)}
                disabled={isSaving}
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-slate-100 text-slate-500 transition-colors hover:bg-slate-200 hover:text-slate-900 disabled:opacity-50 cursor-pointer"
                aria-label="Tutup dialog konfirmasi"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="p-4 sm:p-5">
              <p
                id="confirm-modal-desc"
                className="text-xs sm:text-sm text-slate-600 leading-relaxed"
              >
                Apakah Anda yakin ingin menyimpan perubahan data ini?
              </p>

              <div className="mt-5 flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-end gap-2 sm:gap-2.5">
                <button
                  type="button"
                  onClick={() => setIsConfirmOpen(false)}
                  disabled={isSaving}
                  className="min-h-[42px] rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs sm:text-sm font-semibold text-slate-700 transition hover:bg-slate-50 disabled:opacity-60 cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="button"
                  onClick={executeSaveChanges}
                  disabled={isSaving}
                  className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-xl bg-[#7A0C0C] px-5 py-2 text-xs sm:text-sm font-semibold text-white transition hover:bg-[#650909] disabled:opacity-60 cursor-pointer"
                >
                  {isSaving && <Loader2 className="h-4 w-4 animate-spin" />}
                  {isSaving ? "Menyimpan..." : "Yakin"}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
