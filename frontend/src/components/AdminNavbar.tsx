"use client";

import React, { useState, useMemo, useRef, useEffect } from "react";
import Link from "next/link";
import Image from "next/image";
import { usePathname, useRouter } from "next/navigation";
import {
  Menu,
  X,
  LogOut,
  User,
} from "lucide-react";
import { authApi } from "@/lib/api";
import { useAuth } from "@/context/AuthContext";
import { isReadOnlyAdmin } from "@/lib/admin-positions";
import AdminNotificationBell from "@/components/AdminNotificationBell";

export interface AdminNavbarProps {
  adminName?: string;
  adminRole?: string;
  onLogout?: () => void;
}

export default function AdminNavbar({
  adminName,
  adminRole,
  onLogout,
}: AdminNavbarProps) {
  const pathname = usePathname();
  const router = useRouter();
  const { user: contextUser } = useAuth();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [profileDropdownOpen, setProfileDropdownOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!profileDropdownOpen) return;

    const handleClickOutside = (event: MouseEvent) => {
      if (
        dropdownRef.current &&
        !dropdownRef.current.contains(event.target as Node)
      ) {
        setProfileDropdownOpen(false);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setProfileDropdownOpen(false);
      }
    };

    document.addEventListener("mousedown", handleClickOutside);
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [profileDropdownOpen]);

  const normalizedPath = pathname?.replace(/\/+$/, "") || "/";
  const adminUser = contextUser?.role === "Admin" ? contextUser : null;

  const resolvedAdminName =
    adminName ?? adminUser?.nama ?? adminUser?.username ?? "Admin";
  const resolvedAdminRole =
    adminRole ??
    adminUser?.jabatan_label ??
    adminUser?.role_detail ??
    "Administrator";

  const handleLogout = async () => {
    if (onLogout) {
      onLogout();
    } else {
      await authApi.adminLogout();
      router.replace("/admin/login");
    }
  };

  const isReadOnly = useMemo(() => {
    return (
      isReadOnlyAdmin(adminUser) ||
      isReadOnlyAdmin(adminRole ? { jabatan_label: adminRole } : null)
    );
  }, [adminUser, adminRole]);

  const navLinks = useMemo(() => {
    const allLinks = [
      { label: "Dashboard", href: "/admin/dashboard" },
      { label: "Prioritas", href: "/admin/prioritas" },
      { label: "Riwayat", href: "/admin/riwayat" },
      { label: "Rekap", href: "/admin/rekap" },
    ];

    if (isReadOnly) {
      return allLinks.filter((item) => item.href !== "/admin/riwayat");
    }

    return allLinks;
  }, [isReadOnly]);

  const isAccountActive = normalizedPath === "/admin/account";

  return (
    <header className="sticky top-0 z-30 w-full bg-white text-slate-800 border-b border-slate-200/80 shadow-2xs font-sans antialiased">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex items-center justify-between gap-4 h-16">
          {/* Sisi Kiri: Logo Lapor Sadhar */}
          <div className="flex items-center gap-3 lg:flex-1 min-w-0">
            <Link
              href="/admin/dashboard"
              className="flex items-center gap-2.5 group focus:outline-none shrink-0"
            >
              <div className="w-9 h-9 rounded-full bg-amber-50 border border-amber-200/80 flex items-center justify-center p-1 shadow-2xs transition-transform group-hover:scale-105 shrink-0">
                <Image
                  src="/assets/logo_usd.png"
                  alt="Logo USD"
                  width={28}
                  height={28}
                  className="w-full h-full object-contain"
                />
              </div>
              <div className="flex flex-col">
                <span className="text-base font-extrabold tracking-tight text-slate-900 group-hover:text-[#7A0C0C] transition-colors leading-tight whitespace-nowrap">
                  Lapor Sadhar
                </span>
                <span className="text-[10px] text-slate-400 font-medium leading-none hidden sm:block whitespace-nowrap">
                  Admin Portal USD
                </span>
              </div>
            </Link>
          </div>

          {/* Tengah: Navigasi Menu Admin (Simetris dengan Pill Style) */}
          <nav
            aria-label="Navigasi Admin"
            className="hidden lg:flex items-center justify-center gap-2 shrink-0"
          >
            {navLinks.map((item) => {
              const isActive =
                normalizedPath === item.href ||
                (item.href === "/admin/dashboard" && normalizedPath === "/admin");
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`text-sm whitespace-nowrap transition-all duration-200 px-4 py-1.5 rounded-full ${
                    isActive
                      ? "bg-[#EBD8D8] text-[#5C0C0C] font-semibold shadow-2xs"
                      : "text-slate-600 hover:text-slate-900 font-medium hover:bg-slate-100/80"
                  }`}
                >
                  {item.label}
                </Link>
              );
            })}
          </nav>

          {/* Sisi Kanan: Notifikasi & Logo Admin */}
          <div className="flex items-center justify-end gap-2.5 sm:gap-3 lg:flex-1 shrink-0">
            {/* Ikon Lonceng Notifikasi Real-time */}
            <AdminNotificationBell isReadOnly={isReadOnly} />

            {/* Profile Avatar & Card Ringkas (Nama Admin, Profil, Keluar Akun) */}
            <div className="relative" ref={dropdownRef}>
              <button
                type="button"
                onClick={() => setProfileDropdownOpen((prev) => !prev)}
                title="Profil Admin"
                aria-label="Menu Profil Admin"
                aria-expanded={profileDropdownOpen}
                aria-haspopup="menu"
                className="flex flex-col items-center justify-center group focus:outline-none focus-visible:ring-2 focus-visible:ring-[#7A0C0C]/40 rounded-lg cursor-pointer p-1 transition-transform"
              >
                <div
                  className={`w-8 h-8 rounded-full border flex items-center justify-center transition-all shadow-2xs ${
                    profileDropdownOpen || isAccountActive
                      ? "border-[#7A0C0C] bg-[#7A0C0C]/10 text-[#7A0C0C]"
                      : "border-slate-300 bg-white text-slate-700 group-hover:border-[#7A0C0C] group-hover:bg-[#7A0C0C]/5 group-hover:text-[#7A0C0C] group-hover:scale-105"
                  }`}
                >
                  <User className="w-4 h-4" />
                </div>
                <span
                  className={`text-[11px] font-semibold mt-0.5 leading-none transition-colors ${
                    profileDropdownOpen || isAccountActive
                      ? "text-[#7A0C0C]"
                      : "text-slate-700 group-hover:text-[#7A0C0C]"
                  }`}
                >
                  Admin
                </span>
              </button>

              {profileDropdownOpen && (
                <div
                  role="menu"
                  aria-label="Menu Profil Admin"
                  className="absolute right-0 mt-2 w-60 bg-white rounded-2xl shadow-xl border border-slate-200/90 py-2 z-50 text-slate-800 animate-in fade-in slide-in-from-top-2 duration-150"
                >
                  <div className="px-4 py-2.5 border-b border-slate-100">
                    <p className="text-xs font-bold text-slate-900 truncate">
                      {resolvedAdminName}
                    </p>
                    <p className="text-[11px] text-slate-500 truncate mt-0.5">
                      {resolvedAdminRole}
                    </p>
                  </div>

                  <div className="py-1">
                    <Link
                      href="/admin/account"
                      role="menuitem"
                      onClick={() => setProfileDropdownOpen(false)}
                      className={`flex items-center gap-2.5 px-4 py-2 text-xs font-medium transition-colors ${
                        isAccountActive
                          ? "bg-[#7A0C0C]/5 text-[#7A0C0C] font-semibold"
                          : "text-slate-700 hover:bg-slate-50 hover:text-[#7A0C0C]"
                      }`}
                    >
                      <User
                        className={`w-4 h-4 ${
                          isAccountActive ? "text-[#7A0C0C]" : "text-slate-400"
                        }`}
                      />
                      <span>Profil</span>
                    </Link>
                  </div>

                  <div className="pt-1 border-t border-slate-100">
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setProfileDropdownOpen(false);
                        void handleLogout();
                      }}
                      className="w-full flex items-center gap-2.5 px-4 py-2 text-xs font-semibold text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
                    >
                      <LogOut className="w-4 h-4" />
                      <span>Keluar Akun</span>
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* Hamburger Button for Mobile / Tablet */}
            <button
              type="button"
              onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
              className="lg:hidden p-2 rounded-xl text-slate-600 hover:bg-slate-100 hover:text-slate-900 cursor-pointer"
              aria-label="Toggle Navigation"
            >
              {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
          </div>
        </div>
      </div>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="lg:hidden border-t border-slate-200 bg-white text-slate-800 font-sans antialiased px-4 py-3 space-y-2 shadow-lg">
          <div className="pb-2 border-b border-slate-100 flex items-center justify-between">
            <div className="min-w-0">
              <p className="text-xs font-bold text-slate-900 truncate">{resolvedAdminName}</p>
              <p className="text-[11px] text-slate-500 truncate">{resolvedAdminRole}</p>
            </div>
            <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold bg-[#7A0C0C]/10 text-[#7A0C0C] shrink-0">
              Admin
            </span>
          </div>

          <div className="space-y-1">
            {navLinks.map((item) => {
              const isActive =
                normalizedPath === item.href ||
                (item.href === "/admin/dashboard" && normalizedPath === "/admin");
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  onClick={() => setMobileMenuOpen(false)}
                  className={`block px-3.5 py-2.5 rounded-xl text-xs font-semibold transition-colors ${
                    isActive
                      ? "bg-[#EBD8D8] text-[#5C0C0C]"
                      : "text-slate-700 hover:bg-slate-50"
                  }`}
                >
                  {item.label}
                </Link>
              );
            })}
          </div>

          <div className="pt-2 border-t border-slate-100">
            <button
              type="button"
              onClick={() => {
                setMobileMenuOpen(false);
                handleLogout();
              }}
              className="w-full flex items-center justify-center gap-2 py-2 text-xs font-semibold text-rose-600 bg-rose-50 hover:bg-rose-100 rounded-xl transition-colors cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Keluar</span>
            </button>
          </div>
        </div>
      )}
    </header>
  );
}
