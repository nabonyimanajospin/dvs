import { Check, Minus } from "lucide-react";
import { getPermissionMatrix, MATRIX_ROLES } from "@/lib/permissions";

const ROLE_NAMES: Record<(typeof MATRIX_ROLES)[number], string> = {
  institution_admin: "Administrator",
  registrar: "Registrar",
  auditor: "Auditor",
};

/** What each role may do, in one table. Read only on purpose: the rules are fixed so an account can never be given more than its role. */
export default function PermissionMatrix({ defaultOpen = false, className = "mt-6" }: { defaultOpen?: boolean; className?: string }) {
  const rows = getPermissionMatrix();
  return (
    <details open={defaultOpen} className={`${className} rounded-lg border border-slate-200 bg-white`}>
      <summary className="cursor-pointer select-none px-4 py-3 text-sm font-semibold text-slate-900">What each role can do</summary>
      <div className="border-t border-slate-100 p-4">
        <p className="max-w-prose text-sm text-slate-600">
          Roles are fixed so that nobody can be given more power than their job needs. To change what someone can do, change their role.
        </p>
        <div className="mt-3 overflow-x-auto">
          <table className="min-w-full text-left text-sm">
            <caption className="sr-only">Permissions by role</caption>
            <thead className="border-b border-slate-200 text-slate-600">
              <tr>
                <th scope="col" className="py-2 pr-4 font-medium">Can</th>
                {MATRIX_ROLES.map((role) => (
                  <th key={role} scope="col" className="px-3 py-2 text-center font-medium">
                    {ROLE_NAMES[role]}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.permission} className="border-b border-slate-100 last:border-b-0">
                  <th scope="row" className="py-2.5 pr-4 font-normal">
                    <span className="font-medium text-slate-900">{row.label}</span>
                    <span className="block text-xs text-slate-500">{row.hint}</span>
                  </th>
                  {MATRIX_ROLES.map((role) => (
                    <td key={role} className="px-3 py-2.5 text-center">
                      {row.roles[role] ? (
                        <span className="inline-flex items-center justify-center text-emerald-700">
                          <Check className="h-4 w-4" aria-hidden="true" />
                          <span className="sr-only">Yes</span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center justify-center text-slate-400">
                          <Minus className="h-4 w-4" aria-hidden="true" />
                          <span className="sr-only">No</span>
                        </span>
                      )}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </details>
  );
}
