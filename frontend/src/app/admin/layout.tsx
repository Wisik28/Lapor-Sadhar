"use client";

import { ProtectedLayout } from '@/components/ProtectedLayout';
import AdminShell from '@/components/AdminShell';

export default function AdminLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <ProtectedLayout
      allowedRoles={['Admin']}
      publicRoutes={['/admin/login', '/admin/forgot-password']}
    >
      <AdminShell>{children}</AdminShell>
    </ProtectedLayout>
  );
}
