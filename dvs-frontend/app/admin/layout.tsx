import { Suspense, type ReactNode } from "react";

import { AdminAuthProvider } from "@/lib/admin-auth";
import AdminWorkspace from "@/components/admin/AdminWorkspace";
import { CardSkeleton } from "@/components/Skeleton";

export default function AdminLayout({ children }: { children: ReactNode }) {
  return (
    <AdminAuthProvider>
      <Suspense fallback={<div className="container-page"><CardSkeleton /></div>}>
        <AdminWorkspace>{children}</AdminWorkspace>
      </Suspense>
    </AdminAuthProvider>
  );
}
