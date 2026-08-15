import type { ReactNode } from "react";

export default function StudentPortalLayout({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-[calc(100vh-120px)] bg-gradient-to-b from-indigo-50/40 to-white">
      {children}
    </div>
  );
}
