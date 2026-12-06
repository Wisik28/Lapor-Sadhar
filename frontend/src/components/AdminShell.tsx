"use client";

import { useEffect, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import AdminNavbar from "@/components/AdminNavbar";

const ADMIN_PUBLIC_ROUTES = ["/admin/login", "/admin/forgot-password"];

export default function AdminShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const normalizedPath = pathname?.replace(/\/+$/, "") || "/";
  const isPublicRoute = ADMIN_PUBLIC_ROUTES.includes(normalizedPath);

  useEffect(() => {
    if (isPublicRoute) {
      document.documentElement.classList.remove("admin-scrollbar-stable");
      return;
    }

    document.documentElement.classList.add("admin-scrollbar-stable");
    return () => {
      document.documentElement.classList.remove("admin-scrollbar-stable");
    };
  }, [isPublicRoute]);

  if (isPublicRoute) {
    return <>{children}</>;
  }

  return (
    <div className="min-h-screen w-full bg-[#F8F9FA] text-slate-800 flex flex-col font-sans antialiased">
      <AdminNavbar />
      <div className="flex-1 w-full flex flex-col">{children}</div>
    </div>
  );
}

