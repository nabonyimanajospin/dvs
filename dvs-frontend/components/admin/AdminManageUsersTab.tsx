"use client";

import PageHeader from "@/components/PageHeader";
import { TableSkeleton } from "@/components/Skeleton";

type PlatformUser = {
  id: string;
  email: string;
  role: string;
  institution_name: string | null;
  is_active: boolean;
  created_at: string;
};

type AdminManageUsersTabProps = {
  users: PlatformUser[];
  loading: boolean;
  togglingUserId: string | null;
  onToggleUser: (userId: string, currentlyActive: boolean) => void;
};

export default function AdminManageUsersTab({
  users,
  loading,
  togglingUserId,
  onToggleUser,
}: AdminManageUsersTabProps) {
  return (
    <div className="card">
      <PageHeader title="All Platform Users" subtitle="Every user account across all institutions on DDVS." />
      {loading && (
        <div className="mt-4">
          <TableSkeleton rows={5} />
        </div>
      )}
      {!loading && users.length === 0 && (
        <p className="mt-4 text-sm text-slate-500">No users found.</p>
      )}
      {!loading && users.length > 0 && (
        <div className="mt-4 overflow-x-auto">
          <table className="min-w-full text-left text-sm">
            <thead className="border-b border-slate-200 text-slate-500">
              <tr>
                <th className="py-3 pr-4 font-medium">Email</th>
                <th className="py-3 pr-4 font-medium">Role</th>
                <th className="py-3 pr-4 font-medium">Institution</th>
                <th className="py-3 pr-4 font-medium">Status</th>
                <th className="py-3 pr-4 font-medium">Joined</th>
                <th className="py-3 pr-4 font-medium">Action</th>
              </tr>
            </thead>
            <tbody>
              {users.map((u) => (
                <tr key={u.id} className="border-b border-slate-100 last:border-b-0">
                  <td className="py-3 pr-4 text-slate-800">{u.email}</td>
                  <td className="py-3 pr-4">
                    <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-700">
                      {u.role.replace("_", " ")}
                    </span>
                  </td>
                  <td className="py-3 pr-4 text-slate-600">
                    {u.institution_name ?? <span className="text-slate-400">—</span>}
                  </td>
                  <td className="py-3 pr-4">
                    <span
                      className={`inline-flex rounded-full px-2 py-0.5 text-xs font-semibold ${
                        u.is_active ? "bg-green-100 text-green-800" : "bg-red-100 text-red-700"
                      }`}
                    >
                      {u.is_active ? "Active" : "Disabled"}
                    </span>
                  </td>
                  <td className="py-3 pr-4 text-slate-500">{new Date(u.created_at).toLocaleDateString()}</td>
                  <td className="py-3 pr-4">
                    {u.role !== "super_admin" && (
                      <button
                        type="button"
                        className={`btn text-xs ${
                          u.is_active
                            ? "btn-outline border-red-300 text-red-600 hover:bg-red-50"
                            : "btn-outline border-green-300 text-green-600 hover:bg-green-50"
                        }`}
                        disabled={togglingUserId === u.id}
                        onClick={() => onToggleUser(u.id, u.is_active)}
                      >
                        {togglingUserId === u.id ? "..." : u.is_active ? "Disable" : "Enable"}
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
