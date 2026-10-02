import { Suspense, type ReactNode } from "react";

import { AdminAuthProvider } from "@/lib/admin-auth";
import AdminWorkspace from "@/components/admin/AdminWorkspace";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { CardSkeleton } from "@/components/Skeleton";

export default function AdminLayout({ children }: { children: ReactNode }) {
  return (
    <AdminAuthProvider>
      <ErrorBoundary sectionName="Admin Console">
        <Suspense fallback={<div className="container-page"><CardSkeleton /></div>}>
          <AdminWorkspace>{children}</AdminWorkspace>
        </Suspense>
      </ErrorBoundary>
    </AdminAuthProvider>
  );
}
