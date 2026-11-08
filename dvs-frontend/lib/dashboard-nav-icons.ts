import {
  BarChart3,
  CheckCircle2,
  ClipboardList,
  Clock,
  CreditCard,
  FileKey,
  FileText,
  FolderPlus,
  Gauge,
  KeyRound,
  Layers,
  LayoutDashboard,
  MonitorSmartphone,
  ScrollText,
  Settings,
  ShieldCheck,
  Smartphone,
  UploadCloud,
  UserCheck,
  Users,
  Workflow,
  type LucideIcon,
} from "lucide-react";

/** One icon per dashboard section, shared by the desktop sidebar and the phone tab bar so they always match. */
export const DASHBOARD_NAV_ICONS: Record<string, LucideIcon> = {
  "/dashboard": LayoutDashboard,
  "/dashboard/workflow": Workflow,
  "/dashboard/documents": FileText,
  "/dashboard/documents/new": UploadCloud,
  "/dashboard/documents/bulk": FolderPlus,
  "/dashboard/documents/pending": Clock,
  "/dashboard/students": Users,
  "/dashboard/verifications": CheckCircle2,
  "/dashboard/audit-logs": ClipboardList,
  "/dashboard/integrity": ShieldCheck,
  "/dashboard/reports": BarChart3,
  "/dashboard/users": UserCheck,
  "/dashboard/templates": Layers,
};

/** Icons for the account items (shown in the phone "More" sheet). */
export const ACCOUNT_ICONS: Record<string, LucideIcon> = {
  "/dashboard/usage": Gauge,
  "/dashboard/billing": CreditCard,
  "/dashboard/settings": Settings,
  "/dashboard/change-password": KeyRound,
  "/dashboard/sessions": MonitorSmartphone,
  "/dashboard/signing": FileKey,
  "/dashboard/two-step": Smartphone,
  "/dashboard/terms": ScrollText,
};
