import type { ReactNode } from "react";

export default function StudentPortalLayout({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-[calc(100vh-120px)]">
      {children}
    </div>
  );
}
