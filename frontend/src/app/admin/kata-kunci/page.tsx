"use client";

import { FormEvent, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  CheckCircle2,
  Loader2,
  Pencil,
  Plus,
  Search,
  ShieldAlert,
  ShieldBan,
  Tags,
  Trash2,
  X,
} from "lucide-react";
import AdminNavbar from "@/components/AdminNavbar";
import {
  severityKeywordApi,
  type SeverityKeywordCounts,
  type SeverityKeywordItem,
  type SeverityKeywordPayload,
  type SeverityKeywordType,
} from "@/lib/api";
import { getCurrentAuthUser } from "@/lib/auth";
import { isReadOnlyAdmin } from "@/lib/admin-positions";
import { formatUserFriendlyError, isAbortError } from "@/lib/networkError";

const SAFETY_GROUP_LABELS: Record<string, string> = {
  kabel_listrik_terbuka: "Kabel Listrik Terbuka",
  risiko_runtuh: "Risiko Runtuh",
  api_atau_asap: "Api atau Asap",
  kebocoran_gas: "Kebocoran Gas",
  limbah_kimia_b3: "Limbah Kimia / B3",
};

const SAFETY_GROUPS = Object.keys(SAFETY_GROUP_LABELS);

const TYPE_TABS: Array<{
  key: SeverityKeywordType;
  label: string;
  icon: typeof Tags;
}> = [
  { key: "keyword", label: "Kata Kunci", icon: Tags },
  { key: "safety_flag", label: "Safety Flag", icon: ShieldAlert },
  { key: "injection", label: "Prompt Injection", icon: ShieldBan },
];

type FormState = {
  type: SeverityKeywordType;
  category: "fasilitas" | "kebersihan";
  severity: "berat" | "sedang";
  group_key: string;
  term: string;
  is_regex: boolean;
  is_active: boolean;
};

const createInitialForm = (type: SeverityKeywordType): FormState => ({
  type,
  category: "fasilitas",
  severity: "berat",
  group_key: SAFETY_GROUPS[0],
  term: "",
  is_regex: type === "injection",
  is_active: true,
});

export default function AdminSeverityKeywordsPage() {
  const router = useRouter();
  const [user] = useState(() => getCurrentAuthUser("admin"));
  const readOnly = isReadOnlyAdmin(user);

  const [items, setItems] = useState<SeverityKeywordItem[]>([]);
  const [counts, setCounts] = useState<SeverityKeywordCounts>({
    keyword: 0,
    safety_flag: 0,
    injection: 0,
    total: 0,
    active_total: 0,
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  // Filter ringkas
  const [activeTab, setActiveTab] = useState<SeverityKeywordType>("keyword");
  const [search, setSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState<"all" | "fasilitas" | "kebersihan">("all");
  const [severityFilter, setSeverityFilter] = useState<"all" | "berat" | "sedang">("all");
  const [groupFilter, setGroupFilter] = useState<string>("all");
  const [statusFilter, setStatusFilter] = useState<"all" | "active" | "inactive">("all");

  // Aksi baris & modal
  const [togglingId, setTogglingId] = useState<number | null>(null);
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<SeverityKeywordItem | null>(null);
  const [form, setForm] = useState<FormState>(() => createInitialForm("keyword"));
  const [formError, setFormError] = useState("");
  const [saving, setSaving] = useState(false);

  const [deletingItem, setDeletingItem] = useState<SeverityKeywordItem | null>(null);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    if (readOnly) {
      router.replace("/admin/prioritas");
    }
  }, [readOnly, router]);

  useEffect(() => {
    if (readOnly) return;
    const controller = new AbortController();

    severityKeywordApi
      .getList({ signal: controller.signal })
      .then((res) => {
        if (controller.signal.aborted) return;
        setItems(res.data);
        setCounts(res.counts);
      })
      .catch((err: unknown) => {
        if (isAbortError(err) || controller.signal.aborted) return;
        setError(formatUserFriendlyError(err, "load", "Gagal memuat daftar kata kunci."));
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      });

    return () => controller.abort();
  }, [readOnly]);

  useEffect(() => {
    if (!editorOpen && !deletingItem) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (editorOpen && !saving) setEditorOpen(false);
      if (deletingItem && !deleting) setDeletingItem(null);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [editorOpen, saving, deletingItem, deleting]);

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((item) => {
      if (item.type !== activeTab) return false;
      if (statusFilter === "active" && !item.is_active) return false;
      if (statusFilter === "inactive" && item.is_active) return false;

      if (activeTab === "keyword") {
        const normalizedCategory = (item.category || "").trim().toLowerCase();
        if (categoryFilter !== "all" && normalizedCategory !== categoryFilter) return false;
        if (severityFilter !== "all" && item.severity !== severityFilter) return false;
      }

      if (activeTab === "safety_flag" && groupFilter !== "all" && item.group_key !== groupFilter) {
        return false;
      }

      if (q) {
        const groupLabel = item.group_key
          ? (SAFETY_GROUP_LABELS[item.group_key] || item.group_key).toLowerCase()
          : "";
        return (
          item.term.toLowerCase().includes(q) ||
          (item.category || "").toLowerCase().includes(q) ||
          groupLabel.includes(q)
        );
      }

      return true;
    });
  }, [items, activeTab, statusFilter, categoryFilter, severityFilter, groupFilter, search]);

  const openCreateModal = () => {
    setEditingItem(null);
    setForm(createInitialForm(activeTab));
    setFormError("");
    setEditorOpen(true);
  };

  const openEditModal = (item: SeverityKeywordItem) => {
    const normalizedCategory =
      (item.category || "").trim().toLowerCase() === "fasilitas"
        ? "fasilitas"
        : "kebersihan";
    setEditingItem(item);
    setForm({
      type: item.type,
      category: normalizedCategory,
      severity: item.severity ?? "berat",
      group_key: item.group_key ?? SAFETY_GROUPS[0],
      term: item.term,
      is_regex: item.is_regex,
      is_active: item.is_active,
    });
    setFormError("");
    setEditorOpen(true);
  };

  const handleSubmitForm = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (saving) return;

    const trimmedTerm = form.term.trim();
    if (!trimmedTerm) {
      setFormError("Kata kunci atau pola wajib diisi.");
      return;
    }

    const payload: SeverityKeywordPayload = {
      type: form.type,
      term: trimmedTerm,
      is_active: form.is_active,
      ...(form.type === "keyword"
        ? { category: form.category, severity: form.severity, is_regex: false }
        : form.type === "safety_flag"
          ? { group_key: form.group_key, is_regex: false }
          : { is_regex: form.is_regex }),
    };

    setSaving(true);
    setFormError("");
    setNotice("");

    try {
      if (editingItem) {
        const res = await severityKeywordApi.update(editingItem.id, payload);
        setItems((prev) =>
          prev.map((row) => (row.id === editingItem.id ? res.data : row))
        );
        setCounts(res.counts);
        setNotice(res.message);
      } else {
        const res = await severityKeywordApi.create(payload);
        setItems((prev) => [res.data, ...prev]);
        setCounts(res.counts);
        setActiveTab(res.data.type);
        setNotice(res.message);
      }
      setEditorOpen(false);
    } catch (err: unknown) {
      setFormError(formatUserFriendlyError(err, "submit", "Gagal menyimpan aturan."));
    } finally {
      setSaving(false);
    }
  };

  const handleToggle = async (item: SeverityKeywordItem) => {
    if (togglingId !== null) return;
    setTogglingId(item.id);
    setError("");
    setNotice("");

    try {
      const res = await severityKeywordApi.toggle(item.id);
      setItems((prev) => prev.map((row) => (row.id === item.id ? res.data : row)));
      setCounts(res.counts);
      setNotice(res.message);
    } catch (err: unknown) {
      setError(formatUserFriendlyError(err, "action", "Gagal mengubah status aturan."));
    } finally {
      setTogglingId(null);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deletingItem || deleting) return;
    setDeleting(true);
    setError("");
    setNotice("");

    try {
      const res = await severityKeywordApi.remove(deletingItem.id);
      setItems((prev) => prev.filter((row) => row.id !== deletingItem.id));
      if (res.counts) setCounts(res.counts);
      setNotice(res.message);
      setDeletingItem(null);
    } catch (err: unknown) {
      setError(formatUserFriendlyError(err, "action", "Gagal menghapus aturan."));
      setDeletingItem(null);
    } finally {
      setDeleting(false);
    }
  };

  if (readOnly) return null;

  return (
    <div className="min-h-screen bg-[#F8F9FA] text-slate-800 flex flex-col">
      <AdminNavbar
        adminName={user?.nama}
        adminRole={user?.jabatan_label || user?.role_detail || "Administrator"}
      />

      <main className="mx-auto w-full max-w-5xl px-4 py-6 sm:px-6 lg:px-8 space-y-5">
        {/* Header Ringkas */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-[#7A0C0C]/10 text-[#7A0C0C]">
              <Tags className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <h1 className="text-lg sm:text-xl font-bold tracking-tight text-slate-900">
                Kata Kunci Keparahan
              </h1>
              <p className="text-xs sm:text-sm text-slate-500">
                Aturan dinamis untuk penilaian keparahan, safety flag, dan deteksi prompt injection.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex h-10 shrink-0 items-center justify-center gap-1.5 rounded-xl bg-[#7A0C0C] px-4 text-xs sm:text-sm font-semibold text-white shadow-2xs transition hover:bg-[#620909] cursor-pointer"
          >
            <Plus className="h-4 w-4" />
            <span>Tambah Aturan</span>
          </button>
        </div>

        {/* Umpan Balik */}
        {notice && (
          <div
            role="status"
            className="flex items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs sm:text-sm text-emerald-800"
          >
            <div className="flex items-center gap-2 min-w-0">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
              <span className="truncate">{notice}</span>
            </div>
            <button
              type="button"
              onClick={() => setNotice("")}
              aria-label="Tutup pesan"
              className="text-emerald-700/70 hover:text-emerald-900 cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

        {error && (
          <div
            role="alert"
            className="flex items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs sm:text-sm text-rose-800"
          >
            <div className="flex items-center gap-2 min-w-0">
              <AlertTriangle className="h-4 w-4 shrink-0 text-rose-600" />
              <span>{error}</span>
            </div>
            <button
              type="button"
              onClick={() => setError("")}
              aria-label="Tutup pesan error"
              className="text-rose-700/70 hover:text-rose-900 cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

        {/* Card Utama */}
        <section className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-xs">
          {/* Baris Tab Tipe & Pencarian */}
          <div className="border-b border-slate-100 p-4 sm:px-5 space-y-3">
            <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
              {/* Segmented Tabs */}
              <div className="inline-flex flex-wrap items-center gap-1 rounded-xl bg-slate-100/90 p-1">
                {TYPE_TABS.map(({ key, label, icon: Icon }) => {
                  const active = activeTab === key;
                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setActiveTab(key)}
                      className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition cursor-pointer ${
                        active
                          ? "bg-white text-[#7A0C0C] shadow-2xs"
                          : "text-slate-600 hover:text-slate-900"
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5" />
                      <span>{label}</span>
                      <span
                        className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
                          active
                            ? "bg-[#7A0C0C]/10 text-[#7A0C0C]"
                            : "bg-slate-200/80 text-slate-600"
                        }`}
                      >
                        {counts[key]}
                      </span>
                    </button>
                  );
                })}
              </div>

              {/* Search & Status */}
              <div className="flex items-center gap-2">
                <div className="relative flex-1 md:w-60">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                  <input
                    type="search"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Cari kata kunci atau pola..."
                    className="h-9 w-full rounded-xl border border-slate-200 bg-slate-50/60 pl-8 pr-3 text-xs text-slate-800 outline-none transition focus:border-[#7A0C0C] focus:bg-white focus:ring-2 focus:ring-[#7A0C0C]/10"
                  />
                </div>
                <select
                  aria-label="Filter status"
                  value={statusFilter}
                  onChange={(e) =>
                    setStatusFilter(e.target.value as "all" | "active" | "inactive")
                  }
                  className="h-9 rounded-xl border border-slate-200 bg-slate-50/60 px-2.5 text-xs font-medium text-slate-700 outline-none transition focus:border-[#7A0C0C] focus:bg-white cursor-pointer"
                >
                  <option value="all">Semua Status</option>
                  <option value="active">Aktif</option>
                  <option value="inactive">Nonaktif</option>
                </select>
              </div>
            </div>

            {/* Sub-filter Kontekstual */}
            {activeTab === "keyword" && (
              <div className="flex flex-wrap items-center gap-2 pt-0.5">
                <div className="flex items-center gap-1">
                  {(["all", "fasilitas", "kebersihan"] as const).map((cat) => (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setCategoryFilter(cat)}
                      className={`rounded-full px-2.5 py-1 text-[11px] font-semibold transition cursor-pointer ${
                        categoryFilter === cat
                          ? "bg-slate-900 text-white"
                          : "bg-slate-100 text-slate-600 hover:bg-slate-200/80"
                      }`}
                    >
                      {cat === "all"
                        ? "Semua Kategori"
                        : cat === "fasilitas"
                          ? "Fasilitas"
                          : "Kebersihan"}
                    </button>
                  ))}
                </div>
                <span className="h-3.5 w-px bg-slate-200 hidden sm:inline-block" />
                <div className="flex items-center gap-1">
                  {(["all", "berat", "sedang"] as const).map((sev) => (
                    <button
                      key={sev}
                      type="button"
                      onClick={() => setSeverityFilter(sev)}
                      className={`rounded-full px-2.5 py-1 text-[11px] font-semibold transition cursor-pointer ${
                        severityFilter === sev
                          ? "bg-[#7A0C0C] text-white"
                          : "bg-slate-100 text-slate-600 hover:bg-slate-200/80"
                      }`}
                    >
                      {sev === "all"
                        ? "Semua Keparahan"
                        : sev === "berat"
                          ? "Berat"
                          : "Sedang"}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {activeTab === "safety_flag" && (
              <div className="flex flex-wrap items-center gap-1 pt-0.5">
                <button
                  type="button"
                  onClick={() => setGroupFilter("all")}
                  className={`rounded-full px-2.5 py-1 text-[11px] font-semibold transition cursor-pointer ${
                    groupFilter === "all"
                      ? "bg-slate-900 text-white"
                      : "bg-slate-100 text-slate-600 hover:bg-slate-200/80"
                  }`}
                >
                  Semua Grup
                </button>
                {SAFETY_GROUPS.map((group) => (
                  <button
                    key={group}
                    type="button"
                    onClick={() => setGroupFilter(group)}
                    className={`rounded-full px-2.5 py-1 text-[11px] font-semibold transition cursor-pointer ${
                      groupFilter === group
                        ? "bg-[#7A0C0C] text-white"
                        : "bg-slate-100 text-slate-600 hover:bg-slate-200/80"
                    }`}
                  >
                    {SAFETY_GROUP_LABELS[group]}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Daftar Aturan */}
          {loading ? (
            <div className="py-16 flex flex-col items-center justify-center gap-2 text-slate-400">
              <Loader2 className="h-5 w-5 animate-spin text-[#7A0C0C]" />
              <p className="text-xs font-medium">Memuat aturan kata kunci...</p>
            </div>
          ) : filteredItems.length === 0 ? (
            <div className="py-14 px-6 text-center">
              <p className="text-sm font-semibold text-slate-700">
                Tidak ada aturan yang cocok
              </p>
              <p className="mt-1 text-xs text-slate-400">
                Ubah filter pencarian atau tambahkan aturan baru.
              </p>
            </div>
          ) : (
            <ul className="divide-y divide-slate-100">
              {filteredItems.map((item) => {
                const isToggling = togglingId === item.id;
                return (
                  <li
                    key={item.id}
                    className="flex items-center justify-between gap-3 px-4 py-3 sm:px-5 transition-colors hover:bg-slate-50/75"
                  >
                    <div className="min-w-0 flex-1 flex flex-wrap items-center gap-2">
                      <span
                        className={`text-xs sm:text-sm break-all ${
                          item.is_regex
                            ? "font-mono rounded-md bg-slate-100 px-2 py-0.5 text-[11px] sm:text-xs text-slate-800"
                            : "font-semibold text-slate-900"
                        } ${!item.is_active ? "line-through opacity-45" : ""}`}
                      >
                        {item.term}
                      </span>

                      {item.type === "keyword" && item.category && (
                        <span
                          className={`inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-semibold capitalize ${
                            item.category.toLowerCase() === "kebersihan"
                              ? "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200/70"
                              : "bg-orange-50 text-orange-700 ring-1 ring-orange-200/70"
                          }`}
                        >
                          {item.category}
                        </span>
                      )}

                      {item.type === "keyword" && item.severity && (
                        <span
                          className={`inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-semibold capitalize ${
                            item.severity === "berat"
                              ? "bg-rose-50 text-rose-700 ring-1 ring-rose-200/70"
                              : "bg-amber-50 text-amber-700 ring-1 ring-amber-200/70"
                          }`}
                        >
                          {item.severity}
                        </span>
                      )}

                      {item.type === "safety_flag" && item.group_key && (
                        <span className="inline-flex items-center rounded-full bg-rose-50 px-2 py-0.5 text-[10px] font-semibold text-rose-700 ring-1 ring-rose-200/70">
                          {SAFETY_GROUP_LABELS[item.group_key] || item.group_key}
                        </span>
                      )}

                      {item.type === "injection" && (
                        <span
                          className={`inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                            item.is_regex
                              ? "bg-violet-50 text-violet-700 ring-1 ring-violet-200/70"
                              : "bg-slate-100 text-slate-600"
                          }`}
                        >
                          {item.is_regex ? "Regex" : "Teks Biasa"}
                        </span>
                      )}
                    </div>

                    {/* Aksi Baris: Toggle + Edit + Hapus */}
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        role="switch"
                        aria-checked={item.is_active}
                        aria-label={
                          item.is_active
                            ? `Nonaktifkan ${item.term}`
                            : `Aktifkan ${item.term}`
                        }
                        disabled={isToggling}
                        onClick={() => void handleToggle(item)}
                        className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors cursor-pointer disabled:opacity-50 ${
                          item.is_active ? "bg-emerald-500" : "bg-slate-300"
                        }`}
                      >
                        <span
                          className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow-2xs transition-transform ${
                            item.is_active ? "translate-x-[18px]" : "translate-x-[3px]"
                          }`}
                        />
                      </button>

                      <button
                        type="button"
                        onClick={() => openEditModal(item)}
                        aria-label={`Ubah ${item.term}`}
                        className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700 transition cursor-pointer"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>

                      <button
                        type="button"
                        onClick={() => setDeletingItem(item)}
                        aria-label={`Hapus ${item.term}`}
                        className="p-1.5 rounded-lg text-slate-400 hover:bg-rose-50 hover:text-rose-600 transition cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}

          {/* Footer Ringkas */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 bg-slate-50/70 px-4 py-2.5 sm:px-5 text-[11px] text-slate-500">
            <span>
              Menampilkan <strong className="text-slate-700">{filteredItems.length}</strong> aturan
            </span>
            <span>
              Total aktif: <strong className="text-slate-700">{counts.active_total}</strong> / {counts.total}
            </span>
          </div>
        </section>
      </main>

      {/* Modal Tambah / Ubah Aturan */}
      {editorOpen && (
        <div
          onClick={() => {
            if (!saving) setEditorOpen(false);
          }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-labelledby="keyword-modal-title"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl border border-slate-200 bg-white shadow-xl overflow-hidden"
          >
            <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
              <h2 id="keyword-modal-title" className="text-sm sm:text-base font-bold text-slate-900">
                {editingItem ? "Ubah Aturan Kata Kunci" : "Tambah Aturan Baru"}
              </h2>
              <button
                type="button"
                disabled={saving}
                onClick={() => setEditorOpen(false)}
                aria-label="Tutup modal"
                className="flex h-8 w-8 items-center justify-center rounded-full bg-slate-100 text-slate-500 hover:bg-slate-200 hover:text-slate-800 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSubmitForm} className="p-5 space-y-4">
              {formError && (
                <div
                  role="alert"
                  className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2.5 text-xs text-rose-800"
                >
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-600" />
                  <span>{formError}</span>
                </div>
              )}

              {/* Tipe Aturan */}
              <div>
                <span className="mb-1.5 block text-xs font-semibold text-slate-700">
                  Tipe Aturan
                </span>
                <div className="grid grid-cols-3 gap-1.5 rounded-xl bg-slate-100 p-1">
                  {TYPE_TABS.map(({ key, label }) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() =>
                        setForm((prev) => ({
                          ...prev,
                          type: key,
                          is_regex: key === "injection" ? prev.type === "injection" ? prev.is_regex : true : false,
                        }))
                      }
                      className={`rounded-lg py-1.5 text-[11px] font-semibold transition cursor-pointer ${
                        form.type === key
                          ? "bg-white text-[#7A0C0C] shadow-2xs"
                          : "text-slate-600 hover:text-slate-900"
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Field Kondisional per Tipe */}
              {form.type === "keyword" && (
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label
                      htmlFor="kw-category"
                      className="mb-1.5 block text-xs font-semibold text-slate-700"
                    >
                      Kategori
                    </label>
                    <select
                      id="kw-category"
                      value={form.category}
                      onChange={(e) =>
                        setForm((prev) => ({
                          ...prev,
                          category: e.target.value as "fasilitas" | "kebersihan",
                        }))
                      }
                      className="h-10 w-full rounded-xl border border-slate-300 bg-white px-3 text-xs sm:text-sm text-slate-800 outline-none focus:border-[#7A0C0C] focus:ring-2 focus:ring-[#7A0C0C]/15"
                    >
                      <option value="fasilitas">Fasilitas</option>
                      <option value="kebersihan">Kebersihan</option>
                    </select>
                  </div>

                  <div>
                    <label
                      htmlFor="kw-severity"
                      className="mb-1.5 block text-xs font-semibold text-slate-700"
                    >
                      Keparahan
                    </label>
                    <select
                      id="kw-severity"
                      value={form.severity}
                      onChange={(e) =>
                        setForm((prev) => ({
                          ...prev,
                          severity: e.target.value as "berat" | "sedang",
                        }))
                      }
                      className="h-10 w-full rounded-xl border border-slate-300 bg-white px-3 text-xs sm:text-sm text-slate-800 outline-none focus:border-[#7A0C0C] focus:ring-2 focus:ring-[#7A0C0C]/15"
                    >
                      <option value="berat">Berat</option>
                      <option value="sedang">Sedang</option>
                    </select>
                  </div>
                </div>
              )}

              {form.type === "safety_flag" && (
                <div>
                  <label
                    htmlFor="kw-group"
                    className="mb-1.5 block text-xs font-semibold text-slate-700"
                  >
                    Grup Bahaya Keselamatan
                  </label>
                  <select
                    id="kw-group"
                    value={form.group_key}
                    onChange={(e) =>
                      setForm((prev) => ({ ...prev, group_key: e.target.value }))
                    }
                    className="h-10 w-full rounded-xl border border-slate-300 bg-white px-3 text-xs sm:text-sm text-slate-800 outline-none focus:border-[#7A0C0C] focus:ring-2 focus:ring-[#7A0C0C]/15"
                  >
                    {SAFETY_GROUPS.map((group) => (
                      <option key={group} value={group}>
                        {SAFETY_GROUP_LABELS[group]} ({group})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {/* Input Kata Kunci / Pola */}
              <div>
                <label
                  htmlFor="kw-term"
                  className="mb-1.5 block text-xs font-semibold text-slate-700"
                >
                  {form.type === "injection" && form.is_regex
                    ? "Pola Regex"
                    : "Kata Kunci / Frasa"}
                </label>
                <input
                  id="kw-term"
                  type="text"
                  required
                  maxLength={255}
                  value={form.term}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, term: e.target.value }))
                  }
                  placeholder={
                    form.type === "injection" && form.is_regex
                      ? "Contoh: /abaikan\\s+instruksi/i"
                      : "Contoh: plafon bocor"
                  }
                  className={`h-10 w-full rounded-xl border border-slate-300 bg-white px-3.5 text-xs sm:text-sm text-slate-900 outline-none transition focus:border-[#7A0C0C] focus:ring-2 focus:ring-[#7A0C0C]/15 ${
                    form.type === "injection" && form.is_regex ? "font-mono" : ""
                  }`}
                />
                {form.type === "injection" && form.is_regex && (
                  <p className="mt-1 text-[11px] text-slate-400">
                    Gunakan delimiter PCRE yang valid (mis. <code>/pola/i</code>).
                  </p>
                )}
              </div>

              {/* Opsi Regex (khusus injection) & Status Aktif */}
              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                {form.type === "injection" && (
                  <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={form.is_regex}
                      onChange={(e) =>
                        setForm((prev) => ({ ...prev, is_regex: e.target.checked }))
                      }
                      className="h-4 w-4 rounded border-slate-300 accent-[#7A0C0C]"
                    />
                    <span>Gunakan Regex</span>
                  </label>
                )}

                <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.is_active}
                    onChange={(e) =>
                      setForm((prev) => ({ ...prev, is_active: e.target.checked }))
                    }
                    className="h-4 w-4 rounded border-slate-300 accent-[#7A0C0C]"
                  />
                  <span>Langsung aktifkan</span>
                </label>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => setEditorOpen(false)}
                  className="h-10 rounded-xl border border-slate-300 bg-white px-4 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-[#7A0C0C] px-5 text-xs font-semibold text-white hover:bg-[#620909] disabled:opacity-60 cursor-pointer"
                >
                  {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  <span>{saving ? "Menyimpan..." : "Simpan"}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Konfirmasi Hapus */}
      {deletingItem && (
        <div
          onClick={() => {
            if (!deleting) setDeletingItem(null);
          }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-4 backdrop-blur-xs"
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="delete-keyword-title"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-5 shadow-xl space-y-4"
          >
            <div className="flex items-start gap-3">
              <div className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-rose-100 text-rose-600">
                <Trash2 className="h-4 w-4" />
              </div>
              <div className="min-w-0">
                <h3 id="delete-keyword-title" className="text-sm font-bold text-slate-900">
                  Hapus Aturan Kata Kunci?
                </h3>
                <p className="mt-1 text-xs text-slate-600 leading-relaxed break-all">
                  Aturan <strong className="text-slate-900">&ldquo;{deletingItem.term}&rdquo;</strong> akan dihapus permanen dan langsung tidak digunakan pada analisis keparahan.
                </p>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={deleting}
                onClick={() => setDeletingItem(null)}
                className="h-9 rounded-xl border border-slate-300 bg-white px-4 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={() => void handleConfirmDelete()}
                className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-rose-600 px-4 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-60 cursor-pointer"
              >
                {deleting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                <span>{deleting ? "Menghapus..." : "Hapus"}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
